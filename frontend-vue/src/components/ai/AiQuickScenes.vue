<template>
  <div class="ai-quick-scenes" :class="variant">
    <template v-if="variant === 'card'">
      <button
        v-for="scene in sceneCards"
        :key="scene.title"
        class="scene-card"
        :disabled="aiStore.pending"
        @click="$emit('ask', scene.title)"
      >
        <span class="scene-icon">{{ scene.icon }}</span>
        <span class="scene-text">
          <strong>{{ scene.title }}</strong>
          <small>{{ scene.desc }}</small>
        </span>
        <el-icon v-if="aiStore.pending" class="scene-loading"><Loading /></el-icon>
      </button>
    </template>

    <template v-else>
      <button
        v-for="scene in sceneCards"
        :key="scene.title"
        class="scene-chip"
        :disabled="aiStore.pending"
        @click="$emit('ask', scene.title)"
      >
        <span class="chip-icon">{{ scene.icon }}</span>
        {{ scene.title }}
      </button>
    </template>
  </div>
</template>

<script setup>
import { Loading } from '@element-plus/icons-vue';
import { useAiStore } from '@/store/ai';

defineProps({
  variant: {
    type: String,
    default: 'card'
  }
});

defineEmits(['ask']);

const aiStore = useAiStore();

const sceneCards = [
  { icon: '📍', title: '推荐附近美食', desc: '按位置找好店' },
  { icon: '🍲', title: '推荐商家菜品', desc: '这家店点什么' },
  { icon: '💡', title: '解答美食问题', desc: '烹饪与吃法百科' },
  { icon: '📅', title: '预订建议', desc: '时间人数点单规划' }
];
</script>

<style scoped lang="scss">
.ai-quick-scenes.card {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.scene-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  text-align: left;
  background: var(--ai-surface);
  border: 1px solid var(--ai-border);
  border-radius: 12px;
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border 0.2s ease;

  &:hover:not(:disabled) {
    transform: translateY(-2px);
    border: 1.5px solid var(--dp-primary);
    box-shadow: var(--ai-shadow-bubble);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }
}

.scene-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 38px;
  height: 38px;
  font-size: 24px;
  background: var(--ai-gradient-soft);
  border-radius: 10px;
}

.scene-text {
  display: grid;
  gap: 2px;
  min-width: 0;

  strong {
    font-size: 14px;
    font-weight: 600;
    color: var(--ai-text-title);
  }

  small {
    font-size: 12px;
    color: var(--ai-text-dim);
  }
}

.scene-loading {
  margin-left: auto;
  color: var(--dp-primary);
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.scene-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  font-size: 13px;
  color: var(--ai-text-body);
  background: var(--ai-surface);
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
    opacity: 0.55;
  }
}
</style>
