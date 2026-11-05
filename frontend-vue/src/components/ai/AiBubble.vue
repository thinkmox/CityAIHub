<template>
  <div class="ai-bubble-row" :class="message.role">
    <div v-if="isAssistant" class="ai-avatar" :class="{ waiting: isWaiting, streaming: isStreaming }">
      <el-icon><MagicStick /></el-icon>
    </div>

    <div class="bubble-col">
      <div class="ai-bubble" :class="[message.role, { 'is-error': isError }]">
        <div v-if="isError" class="error-row">
          <span class="degrade-badge">{{ message.degraded ? '已切换降级回答' : '回答失败' }}</span>
          <button class="retry-link" :disabled="aiStore.pending" @click="$emit('retry', message.id)">重试</button>
        </div>

        <template v-if="isWaiting">
          <div class="typing-dots">
            <span></span><span></span><span></span>
          </div>
          <p v-if="waitingDetail" class="waiting-detail">{{ waitingDetail }}</p>
        </template>

        <template v-else>
          <div class="md-body"><span v-html="renderedContent"></span><span v-if="isStreaming" class="stream-caret"></span></div>

          <div v-if="message.cards?.length" class="card-list">
            <button
              v-for="card in message.cards"
              :key="card.name"
              class="shop-card"
              :disabled="!card.shopId"
              @click="openShop(card)"
            >
              <span class="card-emoji">{{ shopEmoji(card.name) }}</span>
              <span class="card-main">
                <span class="card-line1">
                  <strong>{{ card.name }}</strong>
                  <span class="score-chip">⭐ {{ card.score }}</span>
                </span>
                <span class="card-line2">
                  <b>{{ card.shopId ? '人均' : '' }} ¥{{ card.price }}</b>
                </span>
                <span class="card-reason">{{ card.reason }}</span>
              </span>
            </button>
          </div>
        </template>
      </div>

      <div class="bubble-footer" :class="message.role">
        <span class="bubble-time">{{ timeText }}</span>
        <button
          v-if="isAssistant && !isWaiting && !isStreaming && message.content"
          class="copy-btn"
          @click="copyContent"
        >
          {{ copied ? '已复制' : '复制' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { MagicStick } from '@element-plus/icons-vue';
import { renderMarkdown } from '@/utils/markdown';
import { useAiStore } from '@/store/ai';

const props = defineProps({
  message: {
    type: Object,
    required: true
  }
});

defineEmits(['retry']);

const router = useRouter();
const aiStore = useAiStore();
const copied = ref(false);

const isAssistant = computed(() => props.message.role === 'assistant');
const isWaiting = computed(() => props.message.status === 'waiting');
const isStreaming = computed(() => props.message.status === 'streaming');
const isError = computed(() => isAssistant.value && props.message.status === 'error');

const renderedContent = computed(() => renderMarkdown(props.message.content));

// waiting 态正文用打字点动画替代，第二行起的状态明细（如轮询进度）保留为弱化文本
const waitingDetail = computed(() => {
  const lines = String(props.message.content || '').split('\n');
  return lines.length > 1 ? lines.slice(1).join(' ') : '';
});

const timeText = computed(() => {
  const raw = props.message.createdTime || (props.message.id > 1e12 && props.message.id < 1e14 ? props.message.id : null);
  const date = raw ? new Date(raw) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return '';
  }
  const hour = `${date.getHours()}`.padStart(2, '0');
  const minute = `${date.getMinutes()}`.padStart(2, '0');
  return `${hour}:${minute}`;
});

function shopEmoji(name = '') {
  const rules = [
    [/火锅|锅|涮/, '🍲'],
    [/咖啡|奶茶|茶|饮/, '☕'],
    [/面|粉|米线/, '🍜'],
    [/串|烧烤|烤肉|烤鱼|烤/, '🍢'],
    [/甜品|蛋糕|烘焙|面包|糕/, '🍰'],
    [/日料|寿司|刺身|日式/, '🍣'],
    [/炸鸡|汉堡|快餐|披萨/, '🍗'],
    [/饺|包子|早点|早餐/, '🥟'],
    [/川菜|湘菜|辣|麻辣|香锅/, '🌶️'],
    [/海鲜|小龙虾|蟹/, '🦞']
  ];
  const hit = rules.find(([pattern]) => pattern.test(name));
  return hit ? hit[1] : '🍽️';
}

function openShop(card) {
  if (card.shopId) {
    router.push(`/shop/${card.shopId}`);
  }
}

async function copyContent() {
  try {
    await navigator.clipboard.writeText(props.message.content);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 1500);
  } catch {
    // 剪贴板不可用（非安全上下文等）时静默失败
  }
}
</script>

<style scoped lang="scss">
.ai-bubble-row.user {
  .bubble-col {
    align-items: flex-end;
  }
}

.bubble-col {
  display: grid;
  justify-items: start;
  gap: 4px;
  min-width: 0;
}

.ai-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: var(--ai-avatar-size);
  height: var(--ai-avatar-size);
  margin-top: 2px;
  color: #fff;
  font-size: 17px;
  background: var(--ai-gradient);
  border-radius: 50%;
  box-shadow: var(--ai-shadow-bubble);
}

.ai-avatar.waiting {
  animation: ai-avatar-pulse 1.6s ease-in-out infinite;
}

.ai-avatar.streaming {
  box-shadow: 0 2px 14px rgba(255, 103, 0, 0.35);
}

.ai-bubble {
  position: relative;
  max-width: min(86%, 560px);
  padding: 12px 14px;
  font-size: 14px;
  line-height: 1.75;
  color: var(--ai-text-body);
  word-break: break-word;
  background: var(--ai-surface);
  border: 1px solid var(--ai-border);
  border-radius: var(--ai-radius-bubble);
  border-bottom-left-radius: 4px;
  box-shadow: var(--ai-shadow-bubble);
}

.ai-bubble.user {
  color: #fff;
  background: var(--ai-gradient);
  border: none;
  border-radius: var(--ai-radius-bubble);
  border-bottom-right-radius: 4px;
}

.ai-bubble.user :deep(.md-body) {
  strong {
    color: #ffe3c9;
  }

  code {
    color: #fff;
    background: rgba(255, 255, 255, 0.18);
  }
}

.ai-bubble.is-error::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 3px;
  background: var(--ai-gradient);
  border-radius: var(--ai-radius-bubble) var(--ai-radius-bubble) 0 0;
}

.error-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px dashed var(--ai-border);
}

.degrade-badge {
  padding: 2px 8px;
  font-size: 11px;
  color: var(--dp-primary);
  background: var(--dp-primary-light);
  border-radius: 999px;
}

.retry-link {
  padding: 0;
  font-size: 12px;
  color: var(--dp-primary);
  text-decoration: underline;
  background: none;
  border: none;
  cursor: pointer;
}

.retry-link:disabled {
  color: var(--ai-text-dim);
  cursor: not-allowed;
}

.typing-dots {
  display: inline-flex;
  gap: 5px;
  padding: 4px 0;

  span {
    width: 7px;
    height: 7px;
    background: var(--dp-primary);
    border-radius: 50%;
    animation: ai-dot-jump 1.2s ease-in-out infinite;

    &:nth-child(2) {
      animation-delay: 0.15s;
    }

    &:nth-child(3) {
      animation-delay: 0.3s;
    }
  }
}

.waiting-detail {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--ai-text-dim);
}

.stream-caret {
  display: inline-block;
  width: 3px;
  height: 1em;
  margin-left: 2px;
  vertical-align: -0.15em;
  background: var(--dp-primary);
  animation: ai-caret-blink 0.9s step-end infinite;
}

/* Markdown 排版规格（§1.2）：v-html 内容不带 scoped 标记，用 :deep 穿透 */
.md-body {
  :deep(h1),
  :deep(h2),
  :deep(h3),
  :deep(h4) {
    margin: 12px 0 6px;
    font-size: 15px;
    font-weight: 700;
    color: var(--ai-text-title);

    &:first-child {
      margin-top: 0;
    }
  }

  :deep(p) {
    margin: 0 0 6px;

    &:last-child {
      margin-bottom: 0;
    }
  }

  :deep(ul),
  :deep(ol) {
    margin: 6px 0;
    padding-left: 20px;
    line-height: 1.7;
  }

  :deep(strong) {
    color: var(--dp-primary);
  }

  :deep(code) {
    padding: 1px 5px;
    font-size: 13px;
    background: #fff2e8;
    border-radius: 4px;
  }

  :deep(pre) {
    margin: 8px 0;
    padding: 10px 12px;
    overflow-x: auto;
    background: #fff8f3;
    border-radius: 8px;

    code {
      padding: 0;
      background: none;
    }
  }

  :deep(blockquote) {
    margin: 8px 0;
    padding: 2px 10px;
    border-left: 3px solid var(--dp-primary);
    background: var(--dp-primary-light);
    border-radius: 0 6px 6px 0;

    p {
      margin: 4px 0;
    }
  }

  :deep(a) {
    color: var(--dp-primary);
  }
}

.card-list {
  display: grid;
  gap: 10px;
  margin-top: 12px;
}

.shop-card {
  display: flex;
  gap: 12px;
  padding: 12px;
  text-align: left;
  background: #fffaf7;
  border: 1px solid var(--ai-border);
  border-radius: 12px;
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:not(:disabled):hover {
    transform: translateY(-2px);
    box-shadow: var(--ai-shadow-bubble);
  }

  &:disabled {
    cursor: default;
  }
}

.card-emoji {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  font-size: 24px;
  background: var(--ai-gradient-soft);
  border-radius: 10px;
}

.card-main {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.card-line1 {
  display: flex;
  align-items: center;
  gap: 8px;

  strong {
    font-size: 15px;
    font-weight: 700;
    color: var(--ai-text-title);
  }
}

.score-chip {
  flex-shrink: 0;
  padding: 1px 8px;
  font-size: 12px;
  color: #fff;
  background: var(--ai-gradient);
  border-radius: 999px;
}

.card-line2 {
  font-size: 13px;
  color: var(--ai-text-dim);

  b {
    color: var(--dp-primary);
    font-weight: 700;
  }
}

.card-reason {
  display: -webkit-box;
  overflow: hidden;
  font-size: 13px;
  color: var(--ai-text-body);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bubble-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 16px;
}

.bubble-footer.user {
  justify-content: flex-end;
}

.bubble-time {
  font-size: 11px;
  color: var(--ai-text-dim);
}

.copy-btn {
  padding: 0;
  font-size: 11px;
  color: var(--ai-text-dim);
  background: none;
  border: none;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;

  &:hover {
    color: var(--dp-primary);
  }
}

.ai-bubble-row:hover .copy-btn,
.copy-btn:focus-visible {
  opacity: 1;
}
</style>
