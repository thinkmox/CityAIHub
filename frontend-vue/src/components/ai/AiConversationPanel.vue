<template>
  <section class="conversation-panel" :class="{ compact }">
    <div class="panel-header">
      <div class="panel-title">
        <strong>历史会话 {{ aiStore.conversations.length }}</strong>
        <p>点击切换，消息自动恢复</p>
      </div>
      <div class="header-actions">
        <button
          class="round-action ghost"
          title="刷新会话列表"
          :disabled="aiStore.pending"
          @click="aiStore.refreshConversationList()"
        >
          <el-icon><Refresh /></el-icon>
        </button>
        <button class="round-action" title="新建会话" :disabled="aiStore.pending" @click="aiStore.startNewConversation()">
          <el-icon><Plus /></el-icon>
        </button>
      </div>
    </div>

    <div class="conversation-list" v-if="aiStore.conversations.length">
      <button
        v-for="item in aiStore.conversations"
        :key="item.id"
        class="conversation-item"
        :class="{ active: Number(aiStore.conversationId) === Number(item.id) }"
        :disabled="aiStore.pending"
        @click="aiStore.switchConversation(item.id)"
      >
        <strong>{{ item.title || '新会话' }}</strong>
        <span>{{ formatRelativeTime(item.updatedTime || item.createdTime) }}</span>
      </button>
    </div>

    <div v-else class="empty-block">暂无历史会话，点击右上角 + 创建新会话</div>
  </section>
</template>

<script setup>
import { Plus, Refresh } from '@element-plus/icons-vue';
import { useAiStore } from '@/store/ai';

defineProps({
  compact: {
    type: Boolean,
    default: false
  }
});

const aiStore = useAiStore();

function formatRelativeTime(value) {
  if (!value) {
    return '刚刚';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const diff = Date.now() - date.getTime();
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const hhmm = `${`${date.getHours()}`.padStart(2, '0')}:${`${date.getMinutes()}`.padStart(2, '0')}`;

  if (diff < minute) {
    return '刚刚';
  }
  if (diff < hour) {
    return `${Math.floor(diff / minute)}分钟前`;
  }
  if (isSameCalendarDay(new Date(Date.now() - day), date)) {
    return `昨天 ${hhmm}`;
  }
  if (diff < day) {
    return `${Math.floor(diff / hour)}小时前`;
  }
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const dayOfMonth = `${date.getDate()}`.padStart(2, '0');
  return `${month}-${dayOfMonth}`;
}

function isSameCalendarDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
</script>

<style scoped lang="scss">
.conversation-panel {
  display: grid;
  gap: 12px;
  padding: 14px;
  background: var(--ai-gradient-soft);
  border: 1px solid var(--ai-border);
  border-radius: 14px;
}

.conversation-panel.compact {
  padding: 12px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.panel-title {
  min-width: 0;

  strong {
    font-size: 14px;
    color: var(--ai-text-title);
  }

  p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--ai-text-dim);
  }
}

.header-actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
}

.round-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  color: #fff;
  font-size: 14px;
  background: var(--ai-gradient);
  border: none;
  border-radius: 50%;
  cursor: pointer;
  transition: box-shadow 0.2s ease;

  &:hover:not(:disabled) {
    box-shadow: 0 4px 10px rgba(255, 103, 0, 0.3);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  &.ghost {
    color: var(--ai-text-body);
    background: #fff;
    border: 1px solid var(--ai-border);
  }
}

.conversation-list {
  display: grid;
  gap: 8px;
  max-height: 220px;
  overflow-y: auto;
}

.conversation-item {
  position: relative;
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  text-align: left;
  border: 1px solid transparent;
  border-radius: 10px;
  background: #fff;
  cursor: pointer;
  transition: box-shadow 0.2s ease;

  strong {
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    color: var(--ai-text-title);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    font-size: 12px;
    color: var(--ai-text-dim);
  }

  &:hover:not(:disabled) {
    box-shadow: var(--ai-shadow-bubble);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  &.active {
    background: #fff4eb;

    &::before {
      content: '';
      position: absolute;
      inset: 6px auto 6px 0;
      width: 3px;
      background: var(--ai-gradient);
      border-radius: 0 3px 3px 0;
    }

    strong {
      color: var(--dp-primary);
    }
  }
}

.empty-block {
  padding: 14px;
  font-size: 12px;
  color: var(--ai-text-dim);
  text-align: center;
  background: rgba(255, 255, 255, 0.6);
  border-radius: 10px;
}
</style>
