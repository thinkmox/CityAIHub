<template>
  <div class="assistant-trigger hover-lift" @click="aiStore.openDrawer()">
    <el-icon><MagicStick /></el-icon>
    <span class="desktop-only">AI美食助手</span>
  </div>

  <el-drawer
    v-model="aiStore.drawerVisible"
    size="440px"
    class="assistant-drawer"
    append-to-body
  >
    <template #header>
      <div class="drawer-header">
        <span class="drawer-logo"><el-icon><MagicStick /></el-icon></span>
        <strong>AI美食助手</strong>
        <div class="drawer-header-actions">
          <button title="新建会话" :disabled="aiStore.pending" @click="aiStore.startNewConversation()">
            <el-icon><Plus /></el-icon>
          </button>
          <button title="清空当前窗口（历史会话保留）" :disabled="aiStore.pending" @click="aiStore.clearHistory()">
            <el-icon><Delete /></el-icon>
          </button>
        </div>
      </div>
    </template>

    <div class="drawer-content">
      <AiConversationPanel compact />

      <AiQuickScenes variant="chip" @ask="handleQuickAsk" />

      <div class="message-list ai-message-list">
        <AiBubble
          v-for="message in aiStore.history"
          :key="message.id"
          :message="message"
          @retry="aiStore.retryFromMessage"
        />
      </div>

      <AiEditor
        placeholder="输入你的美食问题，回车发送"
        :autosize="{ minRows: 2, maxRows: 4 }"
        @ask="handleQuickAsk"
      />
    </div>
  </el-drawer>
</template>

<script setup>
import { watch } from 'vue';
import { Delete, MagicStick, Plus } from '@element-plus/icons-vue';
import AiBubble from '@/components/ai/AiBubble.vue';
import AiConversationPanel from '@/components/ai/AiConversationPanel.vue';
import AiQuickScenes from '@/components/ai/AiQuickScenes.vue';
import AiEditor from '@/components/ai/AiEditor.vue';
import { useAiStore } from '@/store/ai';

const aiStore = useAiStore();

watch(
  () => aiStore.drawerVisible,
  (visible) => {
    if (visible) {
      aiStore.bootstrapConversations();
    }
  }
);

async function handleQuickAsk(action) {
  await aiStore.sendQuickScene(action);
}
</script>

<style scoped lang="scss">
.assistant-trigger {
  position: fixed;
  right: 18px;
  bottom: 112px;
  z-index: 21;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  color: #fff;
  background: var(--ai-gradient);
  border-radius: 999px;
  box-shadow: 0 10px 20px rgba(255, 103, 0, 0.24);
  cursor: pointer;
}

.drawer-header {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #fff;

  strong {
    font-size: 15px;
  }
}

.drawer-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--ai-avatar-size);
  height: var(--ai-avatar-size);
  color: #fff;
  font-size: 17px;
  background: rgba(255, 255, 255, 0.22);
  border-radius: 50%;
}

.drawer-header-actions {
  display: flex;
  gap: 8px;
  margin-left: auto;

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    color: #fff;
    font-size: 15px;
    background: rgba(255, 255, 255, 0.18);
    border: none;
    border-radius: 8px;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.32);
    }

    &:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
  }
}

.drawer-content {
  display: grid;
  grid-template-rows: auto auto 1fr auto;
  gap: 14px;
  height: 100%;
}

.message-list {
  min-height: 0;
  padding: 4px 2px;
  overflow-y: auto;
}

@media (max-width: 767px) {
  .assistant-trigger {
    right: 12px;
    bottom: 90px;
    padding: 12px;
  }
}
</style>

<style lang="scss">
/* 抽屉 append-to-body 后 teleport 到组件树外，头部/体样式需非 scoped 全局类限定 */
.assistant-drawer .el-drawer__header {
  margin-bottom: 0;
  padding: 14px 16px;
  color: #fff;
  background: var(--ai-gradient);
}

.assistant-drawer .el-drawer__close-btn {
  color: #fff;
}

.assistant-drawer .el-drawer__body {
  padding: 14px;
  background: var(--ai-surface);
}
</style>
