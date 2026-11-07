import { defineStore } from 'pinia';
import { aiApi } from '@/api/modules/ai';
import { buildAiResponse } from '@/mock/handlers';
import { useUserStore } from '@/store/user';

const AI_STORAGE_KEY = 'hm-dianping-ai-store';

function resolveAiStorageKey() {
  return `${AI_STORAGE_KEY}:${localStorage.getItem('hm-dianping-token') || 'guest'}`;
}
const DEFAULT_WELCOME_CONTENT = '你好呀，我是 AI 美食助手。你可以让我推荐附近美食、推荐菜品，或者解答美食问题。';
const AI_STREAM_WAIT_MS = 75000;
const AI_POLL_INTERVAL_MS = 1500;
const AI_POLL_ATTEMPTS = 50;

function createWelcomeMessage() {
  return {
    id: Date.now(),
    role: 'assistant',
    content: DEFAULT_WELCOME_CONTENT,
    status: 'done'
  };
}

// 兼容 localStorage 旧数据：无 status 的历史消息一律视为已完成
function resolveMessageStatus(message) {
  return ['waiting', 'streaming', 'done', 'error'].includes(message?.status) ? message.status : 'done';
}

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(resolveAiStorageKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function wait(duration) {
  return new Promise((resolve) => setTimeout(resolve, duration));
}

function buildPrompt(message, currentShop) {
  if (!currentShop) {
    return message;
  }
  return [
    `当前店铺ID=${currentShop.id}`,
    `店铺名称：${currentShop.name}`,
    `店铺地址：${currentShop.address}`,
    `人均：${currentShop.price}`,
    `用户问题：${message}`
  ].join('\n');
}

function toRecommendCards(items = []) {
  return items.map((item) => ({
    shopId: item.shopId || null,
    name: item.shopName || `店铺 ${item.shopId}`,
    score: item.rating || item.score || '暂无评分',
    price: item.avgPrice || 0,
    reason: item.reason || [item.area, item.address, item.openHours].filter(Boolean).join(' ｜ ')
  }));
}

function buildInsightReply(shop, insight) {
  const lines = [
    `${shop?.name || '这家店'}推荐概览：`,
    insight?.summary || 'AI 已返回分析结果。'
  ];

  if (insight?.signatureDishes?.length) {
    lines.push(`招牌推荐：${insight.signatureDishes.join('、')}`);
  }
  if (insight?.environmentSummary) {
    lines.push(`环境：${insight.environmentSummary}`);
  }
  if (insight?.serviceSummary) {
    lines.push(`服务：${insight.serviceSummary}`);
  }
  if (insight?.suitableCrowd) {
    lines.push(`适合人群：${insight.suitableCrowd}`);
  }
  if (insight?.riskTips?.length) {
    lines.push(`提醒：${insight.riskTips.join('；')}`);
  }

  return lines.filter(Boolean).join('\n\n');
}

function extractErrorMessage(error) {
  return error?.message || 'AI 服务暂时不可用，请稍后再试';
}

function shouldFallbackToMock(error) {
  const message = extractErrorMessage(error).toLowerCase();
  return [
    'network error',
    'failed to fetch',
    'timeout',
    '建立 ai 流式连接失败',
    'waiting ai',
    'stream',
    '服务器异常'
  ].some((keyword) => message.includes(keyword));
}

function normalizeConversation(item) {
  return {
    id: Number(item?.id) || Date.now(),
    title: item?.title || '新会话',
    scene: item?.scene || 'MULTI_AGENT',
    createdTime: item?.createdTime || '',
    updatedTime: item?.updatedTime || item?.createdTime || ''
  };
}

function normalizeMessages(messages = []) {
  const list = messages
    .filter((item) => item && item.role !== 'tool')
    .map((item) => ({
      id: Number(item.id) || Date.now() + Math.random(),
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.content || '',
      createdTime: item.createdTime,
      status: resolveMessageStatus(item)
    }));
  return list.length ? list : [createWelcomeMessage()];
}

/**
 * AI 助手状态：
 * 1. 优先走后端 AI 聊天接口
 * 2. 快捷入口优先命中后端专用推荐/分析接口
 * 3. 对话接口优先使用 SSE 流式接收，失败后降级轮询
 * 4. 支持新建会话、查看历史会话、切换历史消息
 * 5. 后端不可用时降级到本地 mock，并持久化当前聊天窗口
 */
export const useAiStore = defineStore('ai', {
  state: () => {
    const persisted = loadPersistedState();
    return {
      drawerVisible: false,
      currentShopContext: null,
      pending: false,
      // 运行时流式控制（不持久化）：停止生成用
      activeAbortController: null,
      stopRequested: false,
      conversationId: persisted?.conversationId || null,
      conversations: [],
      history: persisted?.history?.length ? persisted.history : [createWelcomeMessage()],
      mode: persisted?.mode || 'backend'
    };
  },
  getters: {
    currentConversationTitle(state) {
      return state.conversations.find((item) => Number(item.id) === Number(state.conversationId))?.title || '当前会话';
    }
  },
  actions: {
    syncState() {
      localStorage.setItem(
        resolveAiStorageKey(),
        JSON.stringify({
          conversationId: this.conversationId,
          history: this.history,
          mode: this.mode
        })
      );
    },
    openDrawer() {
      this.drawerVisible = true;
      void this.bootstrapConversations();
    },
    closeDrawer() {
      this.drawerVisible = false;
    },
    setCurrentShop(shop) {
      this.currentShopContext = shop || null;
    },
    pushMessage(message) {
      this.history.push(message);
      this.syncState();
    },
    patchMessage(messageId, patch) {
      this.history = this.history.map((item) => (item.id === messageId ? { ...item, ...patch } : item));
      this.syncState();
    },
    updateMessageContent(messageId, content) {
      this.patchMessage(messageId, { content });
    },
    /**
     * 中断当前流式/轮询等待，把已生成内容落为最终消息。
     * 流式：abort 触发 replyPromise 用已收 buffer 立即 resolve（不等 75s 超时）。
     * 轮询：waitAssistantByPolling 每轮检查 stopRequested，直接落袋返回。
     */
    stopGeneration() {
      if (!this.pending) {
        return;
      }
      this.stopRequested = true;
      this.activeAbortController?.abort();
    },
    replaceLoadingMessage(messageId, message) {
      this.history = this.history.filter((item) => item.id !== messageId);
      this.history.push(message);
      this.syncState();
    },
    clearHistory() {
      this.conversationId = null;
      this.history = [{
        id: Date.now(),
        role: 'assistant',
        content: '当前聊天窗口已重置，你可以开始一个新问题。历史会话仍可在会话列表中查看。'
      }];
      this.syncState();
    },
    ensureLoggedIn() {
      const userStore = useUserStore();
      if (userStore.isLoggedIn) {
        return true;
      }
      userStore.openLoginDialog();
      this.pushMessage({
        id: Date.now(),
        role: 'assistant',
        content: '请先登录后再使用 AI 助手，这样我才能调用后端聊天接口为你生成更智能的回复。'
      });
      return false;
    },
    async bootstrapConversations() {
      const userStore = useUserStore();
      if (!userStore.isLoggedIn) {
        this.conversations = [];
        return;
      }
      await this.loadConversations();
      if (this.conversationId) {
        await this.switchConversation(this.conversationId, { refreshList: false, silent: true });
      }
    },
    async loadConversations() {
      const userStore = useUserStore();
      if (!userStore.isLoggedIn) {
        this.conversations = [];
        return [];
      }
      const list = await aiApi.listConversations().catch(() => []);
      this.conversations = (list || []).map(normalizeConversation);
      if (this.conversationId && !this.conversations.some((item) => Number(item.id) === Number(this.conversationId))) {
        this.conversationId = null;
      }
      this.syncState();
      return this.conversations;
    },
    async startNewConversation() {
      const userStore = useUserStore();
      if (this.pending) {
        return;
      }
      if (!userStore.isLoggedIn) {
        userStore.openLoginDialog();
        return;
      }
      const conversation = normalizeConversation(await aiApi.createConversation());
      this.conversationId = conversation.id;
      this.history = [createWelcomeMessage()];
      this.mode = 'backend';
      this.conversations = [conversation, ...this.conversations.filter((item) => Number(item.id) !== Number(conversation.id))];
      this.syncState();
    },
    async switchConversation(conversationId, { refreshList = true, silent = false } = {}) {
      const userStore = useUserStore();
      if (this.pending) {
        return;
      }
      if (!userStore.isLoggedIn) {
        if (!silent) {
          userStore.openLoginDialog();
        }
        return;
      }
      const messages = await aiApi.getMessages(conversationId);
      this.conversationId = Number(conversationId);
      this.history = normalizeMessages(messages || []);
      this.mode = 'backend';
      if (refreshList) {
        await this.loadConversations();
      }
      this.syncState();
    },
    async ensureConversation() {
      if (this.conversationId) {
        return this.conversationId;
      }
      const conversation = normalizeConversation(await aiApi.createConversation());
      this.conversationId = conversation.id;
      this.conversations = [conversation, ...this.conversations.filter((item) => Number(item.id) !== Number(conversation.id))];
      this.syncState();
      return this.conversationId;
    },
    async refreshConversationList() {
      await this.loadConversations();
    },
    /**
     * 重试失败/降级的回答：移除该条 assistant 消息，重新发送其上方最近一条用户消息。
     */
    async retryFromMessage(messageId) {
      if (this.pending) {
        return;
      }
      const index = this.history.findIndex((item) => item.id === messageId);
      if (index < 0) {
        return;
      }
      const lastUser = [...this.history.slice(0, index)].reverse().find((item) => item.role === 'user');
      if (!lastUser) {
        return;
      }
      this.history = this.history.slice(0, index);
      this.syncState();
      await this.sendMessage(lastUser.content);
    },
    async sendQuickScene(scene) {
      const action = scene?.trim();
      if (!action) {
        return;
      }
      if (this.pending) {
        // 不再静默忽略：让用户明确知道上一条还在生成
        this.pushMessage({
          id: Date.now(),
          role: 'assistant',
          content: '上一条回复还在生成中，等它结束后再试快捷指令吧。'
        });
        return;
      }
      if (action === '推荐附近美食') {
        return this.sendRecommend();
      }
      if (action === '推荐商家菜品') {
        return this.sendShopInsight(this.currentShopContext);
      }
      if (action === '预订建议') {
        const prompt = this.currentShopContext
          ? `如果我准备去 ${this.currentShopContext.name} 用餐，请给我一份预约时间、人数和点单建议。`
          : '请给我一份通用的餐厅预订建议。';
        return this.sendMessage(prompt, { currentShop: this.currentShopContext });
      }
      if (action === '解答美食问题') {
        return this.sendMessage('火锅蘸料怎么调更好吃？');
      }
      return this.sendMessage(action, { currentShop: this.currentShopContext });
    },
    async sendRecommend(query) {
      if (!this.ensureLoggedIn() || this.pending) {
        return;
      }

      const userStore = useUserStore();
      const finalQuery = query?.trim() || `${userStore.city}附近美食推荐`;
      const loadingId = Date.now() + 1;
      this.pending = true;
      this.stopRequested = false;
      this.pushMessage({ id: Date.now(), role: 'user', content: finalQuery, status: 'done' });
      this.pushMessage({ id: loadingId, role: 'assistant', content: '正在为你检索附近值得去的店铺...', status: 'waiting' });

      try {
        await wait(AI_POLL_INTERVAL_MS);
        const result = await aiApi.recommend({ query: finalQuery, topK: 3, city: userStore.city });
        this.mode = 'backend';
        const content = [result?.summary, result?.missingInfoNotice].filter(Boolean).join('\n\n') || 'AI 已返回推荐结果。';
        this.replaceLoadingMessage(loadingId, {
          id: Date.now() + 2,
          role: 'assistant',
          content,
          cards: toRecommendCards(result?.items || []),
          status: 'done'
        });
      } catch (error) {
        if (!shouldFallbackToMock(error)) {
          this.mode = 'backend';
          this.replaceLoadingMessage(loadingId, {
            id: Date.now() + 2,
            role: 'assistant',
            content: extractErrorMessage(error),
            status: 'error'
          });
        } else {
          const fallback = buildAiResponse(finalQuery, this.currentShopContext);
          this.mode = 'mock';
          this.replaceLoadingMessage(loadingId, {
            id: Date.now() + 2,
            role: 'assistant',
            content: fallback.content,
            cards: fallback.cards || [],
            status: 'error',
            degraded: true
          });
        }
      } finally {
        this.pending = false;
        this.stopRequested = false;
        this.syncState();
      }
    },
    async sendShopInsight(shop = this.currentShopContext) {
      if (!shop) {
        return this.sendMessage('这家店什么菜好吃');
      }
      if (!this.ensureLoggedIn() || this.pending) {
        return;
      }

      const loadingId = Date.now() + 1;
      this.pending = true;
      this.stopRequested = false;
      this.setCurrentShop(shop);
      this.pushMessage({ id: Date.now(), role: 'user', content: `这家店什么菜好吃（${shop.name}）`, status: 'done' });
      this.pushMessage({ id: loadingId, role: 'assistant', content: '正在结合当前店铺信息生成推荐...', status: 'waiting' });

      try {
        await wait(1200);
        const insight = await aiApi.analyzeShop(shop.id);
        this.mode = 'backend';
        this.replaceLoadingMessage(loadingId, {
          id: Date.now() + 2,
          role: 'assistant',
          content: buildInsightReply(shop, insight),
          status: 'done'
        });
      } catch (error) {
        if (!shouldFallbackToMock(error)) {
          this.mode = 'backend';
          this.replaceLoadingMessage(loadingId, {
            id: Date.now() + 2,
            role: 'assistant',
            content: extractErrorMessage(error),
            status: 'error'
          });
        } else {
          const fallback = buildAiResponse('这家店什么菜好吃', shop);
          this.mode = 'mock';
          this.replaceLoadingMessage(loadingId, {
            id: Date.now() + 2,
            role: 'assistant',
            content: fallback.content,
            cards: fallback.cards || [],
            status: 'error',
            degraded: true
          });
        }
      } finally {
        this.pending = false;
        this.stopRequested = false;
        this.syncState();
      }
    },
    async sendMessage(content, extra = {}) {
      const message = content?.trim();
      if (!message || this.pending) {
        return;
      }
      if (!this.ensureLoggedIn()) {
        return;
      }

      this.pending = true;
      this.stopRequested = false;
      this.pushMessage({ id: Date.now(), role: 'user', content: message, status: 'done' });

      const loadingId = Date.now() + 1;
      this.pushMessage({ id: loadingId, role: 'assistant', content: '正在思考中，请稍候...', status: 'waiting' });

      try {
        await wait(1200);
        const reply = await this.askBackend(message, extra.currentShop || this.currentShopContext, loadingId);
        this.replaceLoadingMessage(loadingId, { ...reply, status: 'done' });
        await this.refreshConversationList();
      } catch (error) {
        if (!shouldFallbackToMock(error)) {
          this.mode = 'backend';
          this.replaceLoadingMessage(loadingId, {
            id: Date.now() + 2,
            role: 'assistant',
            content: extractErrorMessage(error),
            status: 'error'
          });
        } else {
          this.mode = 'mock';
          const fallback = buildAiResponse(message, extra.currentShop || this.currentShopContext);
          this.replaceLoadingMessage(loadingId, {
            id: Date.now() + 2,
            role: 'assistant',
            content: fallback.content,
            cards: fallback.cards || [],
            status: 'error',
            degraded: true
          });
        }
      } finally {
        this.pending = false;
        this.stopRequested = false;
        this.activeAbortController = null;
        this.syncState();
      }
    },
    async askBackend(message, currentShop, loadingId) {
      const conversationId = await this.ensureConversation();
      const beforeMessages = await aiApi.getMessages(conversationId).catch(() => []);
      const lastAssistantId = Math.max(0, ...beforeMessages.filter((item) => item.role === 'assistant').map((item) => Number(item.id) || 0));
      const prompt = buildPrompt(message, currentShop);

      try {
        const streamedReply = await this.askBackendByStream({ conversationId, prompt, lastAssistantId, loadingId });
        this.mode = 'backend';
        return streamedReply;
      } catch (error) {
        const pollingReply = await this.waitAssistantByPolling({
          conversationId,
          prompt,
          lastAssistantId,
          loadingId,
          shouldSend: error?.chatSent !== true
        });
        this.mode = 'backend';
        return pollingReply;
      }
    },
    async askBackendByStream({ conversationId, prompt, lastAssistantId, loadingId }) {
      // 用户在 sendMessage 的 1.2s 预等待窗口内已点过停止：直接落袋，不再发起流式
      if (this.stopRequested) {
        return {
          id: Date.now() + 2,
          role: 'assistant',
          content: '（已停止生成，本次未收到内容）'
        };
      }
      const abortController = new AbortController();
      this.activeAbortController = abortController;
      let chatSent = false;

      try {
        const replyPromise = new Promise((resolve, reject) => {
          let resolved = false;
          let streamingStarted = false;
          let streamingBuffer = '';

          const finish = (settle) => {
            if (!resolved) {
              resolved = true;
              settle();
            }
          };

          // stopGeneration() 触发的 abort：把已收内容立即落袋（正常完成后的清理 abort 不走这里）
          abortController.signal.addEventListener('abort', () => {
            if (!this.stopRequested || resolved) {
              return;
            }
            finish(() => resolve({
              id: Date.now() + 2,
              role: 'assistant',
              content: streamingBuffer ? `${streamingBuffer}\n\n（已停止生成）` : '（已停止生成，本次未收到内容）'
            }));
          });

          aiApi.streamConversation(conversationId, {
            signal: abortController.signal,
            onEvent: (event) => {
              const payload = event?.data?.payload ?? event?.data ?? {};
              if (event.event === 'status') {
                if (!streamingStarted) {
                  const detail = payload.detail || payload.status || 'AI 正在处理中...';
                  this.patchMessage(loadingId, { content: `正在思考中，请稍候...\n${detail}`, status: 'waiting' });
                }
                return;
              }

              if (event.event === 'answer_delta') {
                streamingStarted = true;
                streamingBuffer += payload.delta || '';
                this.patchMessage(loadingId, {
                  content: streamingBuffer || 'AI 正在输出中...',
                  status: 'streaming'
                });
                return;
              }

              if (event.event === 'answer_done' && !resolved) {
                finish(() => {
                  abortController.abort();
                  resolve({
                    id: Number(payload.messageId) || Date.now() + 2,
                    role: 'assistant',
                    content: payload.content || streamingBuffer || 'AI 已返回结果，但内容为空。'
                  });
                });
                return;
              }

              if (event.event === 'message') {
                const assistantId = Number(payload.id) || 0;
                if (payload.role === 'assistant' && assistantId > lastAssistantId && !resolved && !streamingStarted) {
                  finish(() => {
                    abortController.abort();
                    resolve({
                      id: assistantId || Date.now() + 2,
                      role: 'assistant',
                      content: payload.content || 'AI 已返回结果，但内容为空。'
                    });
                  });
                }
                return;
              }

              if (event.event === 'error' && !resolved) {
                finish(() => {
                  abortController.abort();
                  reject(new Error(payload.detail || 'AI 流式处理失败'));
                });
              }
            }
          }).catch((error) => {
            if (!resolved && error?.name !== 'AbortError') {
              finish(() => reject(error));
            }
          });
        });

        await aiApi.chat({ conversationId, content: prompt });
        chatSent = true;

        return await Promise.race([
          replyPromise,
          wait(AI_STREAM_WAIT_MS).then(() => {
            throw new Error('等待 AI 流式回复超时');
          })
        ]);
      } catch (error) {
        error.chatSent = chatSent;
        throw error;
      } finally {
        abortController.abort();
        this.activeAbortController = null;
      }
    },
    async waitAssistantByPolling({ conversationId, prompt, lastAssistantId, loadingId, shouldSend = true }) {
      if (shouldSend) {
        await aiApi.chat({ conversationId, content: prompt });
      }

      for (let attempt = 0; attempt < AI_POLL_ATTEMPTS; attempt += 1) {
        if (this.stopRequested) {
          return {
            id: Date.now() + 2,
            role: 'assistant',
            content: '（已停止生成，未等到 AI 回复）'
          };
        }
        this.patchMessage(loadingId, {
          content: `正在思考中，请稍候...\n已切换到轮询模式（第 ${attempt + 1} 次检查）`,
          status: 'waiting'
        });
        await wait(1200);
        const messages = await aiApi.getMessages(conversationId);
        const latestAssistant = [...messages]
          .reverse()
          .find((item) => item.role === 'assistant' && (Number(item.id) || 0) > lastAssistantId);

        if (latestAssistant) {
          return {
            id: Number(latestAssistant.id) || Date.now() + 2,
            role: 'assistant',
            content: latestAssistant.content || 'AI 已返回结果，但内容为空。'
          };
        }
      }

      throw new Error('等待 AI 回复超时');
    }
  }
});
