<template>
  <div class="page-shell">
    <div class="page-container ai-page">
      <section class="ai-layout">
        <article class="left-panel">
          <AiConversationPanel />
          <div class="quick-block">
            <div class="quick-block-title">
              <strong>快捷指令</strong>
              <p>点击即发送，优先命中专用接口</p>
            </div>
            <AiQuickScenes variant="card" @ask="quickAsk" />
          </div>
        </article>

        <article class="chat-panel">
          <header class="chat-toolbar">
            <div class="toolbar-brand">
              <span class="brand-logo"><el-icon><MagicStick /></el-icon></span>
              <strong>AI美食助手</strong>
            </div>
            <div class="toolbar-actions">
              <button class="icon-action" title="新建会话" :disabled="aiStore.pending" @click="aiStore.startNewConversation()">
                <el-icon><Plus /></el-icon>
              </button>
              <button class="icon-action" title="清空当前窗口（历史会话保留）" :disabled="aiStore.pending" @click="aiStore.clearHistory()">
                <el-icon><Delete /></el-icon>
              </button>
            </div>
          </header>

          <div class="chat-head">
            <strong class="chat-title">{{ aiStore.currentConversationTitle }}</strong>
            <span class="chat-meta">
              <span class="meta-chip scene-chip-value">{{ sceneLabel }}</span>
              <span>{{ messageCount }} 条消息</span>
            </span>
          </div>

          <div ref="chatListRef" class="chat-list ai-message-list" @scroll.passive="onScroll">
            <template v-if="isFreshConversation">
              <div class="welcome-card">
                <span class="welcome-avatar"><el-icon><MagicStick /></el-icon></span>
                <h3>你好，我是 AI 美食助手</h3>
                <p>推荐附近美食、点评店铺菜品、解答吃法问题，直接开口就行。</p>
                <div class="welcome-chips">
                  <button v-for="scene in welcomeScenes" :key="scene" :disabled="aiStore.pending" @click="quickAsk(scene)">
                    {{ scene }}
                  </button>
                </div>
              </div>
            </template>
            <template v-else>
              <AiBubble
                v-for="message in visibleHistory"
                :key="message.id"
                :message="message"
                @retry="aiStore.retryFromMessage"
              />
            </template>
          </div>

          <transition name="fade">
            <button v-if="showBackToBottom" class="back-bottom-btn" title="回到底部" @click="scrollToBottom()">
              <el-icon><ArrowDownBold /></el-icon>
            </button>
          </transition>

          <AiEditor @ask="quickAsk" />
        </article>
      </section>
    </div>

    <BottomNav current-tab="ai" />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ArrowDownBold, Delete, MagicStick, Plus } from '@element-plus/icons-vue';
import BottomNav from '@/components/layout/BottomNav.vue';
import AiBubble from '@/components/ai/AiBubble.vue';
import AiConversationPanel from '@/components/ai/AiConversationPanel.vue';
import AiQuickScenes from '@/components/ai/AiQuickScenes.vue';
import AiEditor from '@/components/ai/AiEditor.vue';
import { quickScenes } from '@/mock/data';
import { useAiStore } from '@/store/ai';

const aiStore = useAiStore();
const chatListRef = ref(null);
const isNearBottom = ref(true);

const welcomeScenes = quickScenes;

const SCENE_LABELS = {
  MULTI_AGENT: '多智能体'
};

// 会话里还没有用户发言时，视为空会话：聊天区中央展示欢迎卡
const isFreshConversation = computed(() => aiStore.history.every((item) => item.role !== 'user'));
const visibleHistory = computed(() => (isFreshConversation.value ? [] : aiStore.history));
const messageCount = computed(() => aiStore.history.length);

const sceneLabel = computed(() => {
  const current = aiStore.conversations.find((item) => Number(item.id) === Number(aiStore.conversationId));
  return SCENE_LABELS[current?.scene] || current?.scene || '多智能体';
});

const showBackToBottom = computed(() => !isNearBottom.value);

onMounted(() => {
  aiStore.bootstrapConversations();
});

watch(
  () => [aiStore.history.length, aiStore.history[aiStore.history.length - 1]?.content],
  () => {
    if (isNearBottom.value) {
      nextTick(() => scrollToBottom());
    }
  }
);

function onScroll() {
  const el = chatListRef.value;
  if (!el) {
    return;
  }
  const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
  isNearBottom.value = distance < 80;
}

function scrollToBottom(behavior = 'smooth') {
  const el = chatListRef.value;
  if (!el) {
    return;
  }
  el.scrollTo({ top: el.scrollHeight, behavior });
}

async function quickAsk(scene) {
  await aiStore.sendQuickScene(scene);
}
</script>

<style scoped lang="scss">
.ai-page {
  padding-top: 18px;
}

.ai-layout {
  display: grid;
  grid-template-columns: 320px 1fr;
  gap: 16px;
  align-items: start;
}

.left-panel {
  display: grid;
  gap: 16px;
  padding: 16px;
  background: var(--ai-surface);
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
}

.quick-block-title {
  margin-bottom: 10px;

  strong {
    font-size: 15px;
    color: var(--ai-text-title);
  }

  p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--ai-text-dim);
  }
}

.chat-panel {
  position: relative;
  display: grid;
  grid-template-rows: auto auto 1fr auto;
  /* 限定高度让消息区内部滚动：回到底部钮和编辑器常驻都依赖这一点 */
  height: calc(100vh - 120px);
  min-height: 560px;
  padding: 0;
  overflow: hidden;
  background: var(--ai-surface);
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
}

.chat-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 14px;
  background: var(--ai-gradient-soft);
  border-bottom: 1px solid var(--ai-border);
}

.toolbar-brand {
  display: flex;
  align-items: center;
  gap: 10px;

  strong {
    font-size: 15px;
    color: var(--ai-text-title);
  }
}

.brand-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--ai-avatar-size);
  height: var(--ai-avatar-size);
  color: #fff;
  background: var(--ai-gradient);
  border-radius: 50%;
}

.toolbar-actions {
  display: flex;
  gap: 8px;
}

.icon-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: var(--ai-text-body);
  background: #fff;
  border: 1px solid var(--ai-border);
  border-radius: 8px;
  cursor: pointer;
  transition: color 0.2s ease, border-color 0.2s ease;

  &:hover:not(:disabled) {
    color: var(--dp-primary);
    border-color: var(--dp-primary);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.chat-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px 0;
}

.chat-title {
  font-size: 15px;
  color: var(--ai-text-title);
}

.chat-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ai-text-dim);
}

.meta-chip {
  padding: 2px 8px;
  border-radius: 999px;
}

.scene-chip-value {
  color: var(--dp-primary);
  background: var(--dp-primary-light);
}

.chat-list {
  position: relative;
  min-height: 0;
  padding: 14px 16px;
  overflow-y: auto;
}

.welcome-card {
  display: grid;
  justify-items: center;
  gap: 10px;
  max-width: 420px;
  padding: 32px 24px;
  margin: 8vh auto 0;
  text-align: center;
  background: var(--ai-gradient-soft);
  border: 1px solid var(--ai-border);
  border-radius: 16px;
}

.welcome-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  color: #fff;
  font-size: 26px;
  background: var(--ai-gradient);
  border-radius: 50%;
  box-shadow: 0 6px 16px rgba(255, 103, 0, 0.25);
}

.welcome-card h3 {
  margin: 0;
  font-size: 17px;
  color: var(--ai-text-title);
}

.welcome-card p {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ai-text-body);
}

.welcome-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 6px;

  button {
    padding: 7px 14px;
    font-size: 13px;
    color: var(--ai-text-body);
    background: #fff;
    border: 1.5px solid var(--ai-border);
    border-radius: 999px;
    cursor: pointer;
    transition: border-color 0.2s ease, box-shadow 0.2s ease;

    &:hover:not(:disabled) {
      border-color: var(--dp-primary);
      box-shadow: var(--ai-shadow-bubble);
    }

    &:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
  }
}

.back-bottom-btn {
  position: absolute;
  right: 18px;
  bottom: 110px;
  z-index: 5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  color: var(--dp-primary);
  background: #fff;
  border: 1px solid var(--ai-border);
  border-radius: 50%;
  box-shadow: var(--dp-shadow);
  cursor: pointer;

  &:hover {
    border-color: var(--dp-primary);
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 767px) {
  .ai-layout {
    grid-template-columns: 1fr;
  }

  .chat-panel {
    order: -1;
    height: auto;
    min-height: 70vh;
  }

  .back-bottom-btn {
    bottom: 96px;
  }
}
</style>
