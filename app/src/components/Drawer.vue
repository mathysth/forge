<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { X } from 'lucide-vue-next';

withDefaults(defineProps<{ title: string; subtitle?: string; width?: number }>(), { width: 560 });
const emit = defineEmits<{ close: [] }>();
const onKey = (e: KeyboardEvent) => e.key === 'Escape' && emit('close');
onMounted(() => document.addEventListener('keydown', onKey));
onUnmounted(() => document.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div class="backdrop" @mousedown.self="emit('close')">
      <aside class="drawer" role="dialog" :aria-label="title" :style="{ width: `min(${width}px, 100vw)` }">
        <header>
          <slot name="icon" />
          <div class="titles">
            <h2>{{ title }}</h2>
            <span v-if="subtitle" class="muted">{{ subtitle }}</span>
          </div>
          <button class="btn ghost icon sm" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
        </header>
        <div class="body"><slot /></div>
        <footer v-if="$slots.footer"><slot name="footer" /></footer>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; z-index: 50; background: rgb(32 21 21 / 32%); animation: fade .15s ease-out; }
.drawer { position: absolute; top: 0; right: 0; bottom: 0; display: flex; flex-direction: column; background: var(--surface); box-shadow: var(--shadow-lg); animation: slide .2s ease-out; }
header { display: flex; align-items: center; gap: 12px; padding: 18px 22px; border-bottom: 1px solid var(--border); }
.titles { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.titles h2 { font-size: 17px; }
.titles .muted { font-size: 13px; }
.body { flex: 1; padding: 22px; overflow: auto; }
footer { display: flex; justify-content: flex-end; gap: 8px; padding: 14px 22px; border-top: 1px solid var(--border); }
@keyframes slide { from { transform: translateX(40px); opacity: 0; } }
@keyframes fade { from { opacity: 0; } }
</style>
