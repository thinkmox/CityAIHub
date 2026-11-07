<template>
  <div class="ai-editor">
    <el-input
      v-model="inputValue"
      class="editor-input"
      type="textarea"
      :autosize="autosize"
      :maxlength="500"
      resize="none"
      :placeholder="placeholder"
      @keydown.enter.exact.prevent="submitMessage"
    />

    <div class="editor-toolbar">
      <div class="scene-hint">
        <span class="scene-hint-label">快捷：</span>
        <button
          v-for="scene in sceneTitles"
          :key="scene"
          class="scene-mini-chip"
          :disabled="aiStore.pending"
          @click="$emit('ask', scene)"
        >
          {{ scene }}
        </button>
      </div>

      <div class="editor-actions">
        <span class="word-count">{{ inputValue.length }}/500</span>

        <button
          v-if="aiStore.pending"
          class="stop-btn"
          title="中断生成，保留已生成内容"
          @click="aiStore.stopGeneration()"
        >
          <span class="stop-square"></span>
          停止
        </button>

        <button v-else class="send-btn" :disabled="!canSend" @click="submitMessage">发送</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useAiStore } from '@/store/ai';

defineProps({
  placeholder: {
    type: String,
    default: '例如：北京朝阳区火锅推荐'
  },
  autosize: {
    type: Object,
    default: () => ({ minRows: 3, maxRows: 5 })
  }
});

const emit = defineEmits(['ask']);

const aiStore = useAiStore();
const inputValue = ref('');

const sceneTitles = ['推荐附近美食', '推荐商家菜品', '解答美食问题', '预订建议'];

const canSend = computed(() => Boolean(inputValue.value.trim()) && !aiStore.pending);

function submitMessage() {
  const content = inputValue.value.trim();
  if (!content || aiStore.pending) {
    // 空内容不发请求（按钮已禁用，回车路径兜底）
    return;
  }
  inputValue.value = '';
  aiStore.sendMessage(content);
}

defineExpose({ inputValue });
</script>

<style scoped lang="scss">
.ai-editor {
  padding: 10px 12px 8px;
  background: #fffaf7;
  border: 1px solid var(--ai-border);
  border-radius: 14px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;

  &:focus-within {
    border-color: var(--dp-primary);
    box-shadow: 0 0 0 1px var(--dp-primary), var(--ai-shadow-bubble);
  }

  :deep(.el-textarea__inner) {
    padding: 4px 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ai-text-title);
    background: transparent;
    border: none;
    box-shadow: none;

    &::placeholder {
      color: var(--ai-text-dim);
    }
  }
}

.editor-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 6px;
}

.scene-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}

.scene-hint-label {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--ai-text-dim);
}

.scene-mini-chip {
  flex-shrink: 0;
  padding: 3px 10px;
  font-size: 12px;
  color: var(--ai-text-body);
  background: #fff;
  border: 1px solid var(--ai-border);
  border-radius: 999px;
  cursor: pointer;
  transition: border-color 0.2s ease;

  &:hover:not(:disabled) {
    border-color: var(--dp-primary);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.editor-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 10px;
}

.word-count {
  font-size: 12px;
  color: var(--ai-text-dim);
}

.send-btn {
  padding: 8px 22px;
  font-size: 14px;
  color: #fff;
  background: var(--ai-gradient);
  border: none;
  border-radius: 999px;
  cursor: pointer;
  transition: opacity 0.2s ease, box-shadow 0.2s ease;

  &:hover:not(:disabled) {
    box-shadow: 0 4px 12px rgba(255, 103, 0, 0.3);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }
}

.stop-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 20px;
  font-size: 14px;
  color: #e54d42;
  background: #fff;
  border: 1.5px solid #e54d42;
  border-radius: 999px;
  cursor: pointer;

  &:hover {
    background: #fff1f0;
  }
}

.stop-square {
  width: 10px;
  height: 10px;
  background: #e54d42;
  border-radius: 2px;
}
</style>
