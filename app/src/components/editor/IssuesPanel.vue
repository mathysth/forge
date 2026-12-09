<script setup lang="ts">
import { CircleCheck, TriangleAlert, X } from 'lucide-vue-next';
import { useEditor } from '../../lib/editor';

const emit = defineEmits<{ close: []; select: [id: string] }>();
const { errors, draft } = useEditor();
const stepOf = (message: string) => draft.value.steps.find((s) => message.includes(`(${s.id})`) || message.startsWith(`step ${s.id}:`))?.id;
</script>

<template>
  <aside class="panel">
    <header>
      <span class="tile"><TriangleAlert :size="18" /></span>
      <h2>Issues</h2>
      <button class="btn ghost icon sm" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
    </header>
    <div class="scroll">
      <p v-if="!errors.length" class="clear"><CircleCheck :size="18" />Nothing to fix: the workflow can be saved.</p>
      <button v-for="(e, i) in errors" :key="i" class="issue" :disabled="!stepOf(e)" @click="stepOf(e) && emit('select', stepOf(e)!)">
        <TriangleAlert :size="16" /><span>{{ e }}</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.panel { display: flex; flex-direction: column; width: 420px; flex: none; border-left: 1px solid var(--border); background: var(--surface); }
header { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--border); }
header h2 { flex: 1; font-size: 16px; }
.tile { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid var(--border); border-radius: 6px; color: var(--warn); }
.scroll { padding: 12px; overflow: auto; }
.clear { display: flex; align-items: center; gap: 8px; color: var(--ok); }
.issue { display: flex; gap: 10px; width: 100%; padding: 10px 12px; margin-bottom: 6px; border: 1px solid var(--border); border-radius: 6px; background: var(--warn-soft); color: var(--text); text-align: left; cursor: pointer; }
.issue:disabled { cursor: default; }
.issue svg { color: var(--warn); flex: none; margin-top: 2px; }
</style>
