<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDown, ArrowUp, Bot, BringToFront, SendToBack, Copy, Ellipsis, Gauge, MessageSquare, Pause, ShieldCheck, Signpost, Sparkles, Trash2, TriangleAlert, Wrench, Zap } from 'lucide-vue-next';
import { useEditor } from '../../lib/editor';
import type { StepKind } from '../../lib/model';
import type { Step } from '../../lib/types';

const props = defineProps<{ step: Step; number: number; kind: StepKind; selected: boolean; issues: number; trigger?: string; first?: boolean; last?: boolean }>();
const emit = defineEmits<{ select: []; up: []; down: []; duplicate: []; remove: []; addCase: []; front: []; back: [] }>();
const menu = ref(false);
const KIND = {
  work: { icon: Zap, label: 'Does the work' },
  fresh: { icon: Sparkles, label: 'Fresh agent' },
  check: { icon: ShieldCheck, label: 'Check' },
  fix: { icon: Wrench, label: 'Fix' },
};
const kindInfo = computed(() => KIND[props.kind]);
const editor = useEditor();
const model = computed(() => {
  const m = editor?.state.value?.models?.flatMap((p) => p.models).find((x) => x.value === props.step.model);
  return m ? `${m.name} ${m.version}` : props.step.model ?? '';
});
</script>

<template>
  <div class="card" :class="[kind, { selected, bad: issues }]" role="button" tabindex="0" @click="emit('select')" @keydown.enter="emit('select')">
    <div class="top">
      <span class="tile"><component :is="kindInfo.icon" :size="15" /></span>
      <span class="num">Step {{ number }}</span>
      <span class="kind">{{ kindInfo.label }}</span>
      <span class="spacer" />
      <TriangleAlert v-if="issues" :size="15" class="flag" />
      <MessageSquare v-if="step.notes?.trim()" :size="14" class="muted" />
      <div class="tools" @click.stop>
        <button class="btn ghost icon sm" aria-label="Step actions" @click="menu = !menu"><Ellipsis :size="16" /></button>
        <div v-if="menu" class="menu" @mouseleave="menu = false">
          <button :disabled="first" @click="(menu = false), emit('up')"><ArrowUp :size="15" />Run earlier</button>
          <button :disabled="last" @click="(menu = false), emit('down')"><ArrowDown :size="15" />Run later</button>
          <button @click="(menu = false), emit('duplicate')"><Copy :size="15" />Duplicate</button>
          <button @click="(menu = false), emit('addCase')"><Signpost :size="15" />Add a special case</button>
          <button @click="(menu = false), emit('front')"><BringToFront :size="15" />Bring to front</button>
          <button @click="(menu = false), emit('back')"><SendToBack :size="15" />Send to back</button>
          <button class="danger" @click="(menu = false), emit('remove')"><Trash2 :size="15" />Delete</button>
        </div>
      </div>
    </div>
    <div class="title">{{ step.id || 'untitled' }}</div>
    <code class="skill">{{ step.skill || 'Choose a skill' }}</code>
    <div v-if="trigger || step.context === 'fresh' || step.model || step.effort || step.stop !== 'never' || step.when === 'runtime' || step.map === false" class="chips">
      <span v-if="trigger" class="chip brand">Starts from the {{ trigger.toLowerCase() }}</span>
      <span v-if="step.model" class="chip model"><Bot :size="12" />{{ model }}</span>
      <span v-else-if="step.context === 'fresh' || step.effort" class="chip model"><Bot :size="12" />Fresh agent</span>
      <span v-if="step.effort" class="chip model"><Gauge :size="12" />{{ step.effort }}</span>
      <span v-if="step.stop === 'always'" class="chip warn"><Pause :size="12" />Waits for you</span>
      <span v-else-if="step.stop === 'if-questions'" class="chip">May ask you</span>
      <span v-if="step.when === 'runtime'" class="chip">Needs the running app</span>
      <span v-if="step.map === false" class="chip">No code map</span>
    </div>
  </div>
</template>

<style scoped>
.card { position: relative; display: flex; flex-direction: column; gap: 2px; width: 340px; min-height: 125px; padding: 10px 12px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); box-shadow: var(--shadow); cursor: pointer; transition: border-color .12s, box-shadow .12s; }
.card:hover { border-color: var(--border-strong); box-shadow: 0 4px 14px rgb(32 21 21 / 10%); }
.card.selected { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-soft), 0 4px 14px rgb(105 91 232 / 15%); }
.card.bad { border-color: var(--warn); }
.top { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.tile { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 6px; background: #fff0e8; color: var(--brand); }
.fresh .tile { background: var(--primary-soft); color: var(--primary); }
.check .tile { background: var(--ok-soft); color: var(--ok); }
.fix .tile { background: var(--warn-soft); color: var(--warn); }
.num { font-size: 12px; font-weight: 600; color: var(--muted); }
.kind { font-size: 11.5px; padding: 1px 7px; border-radius: 999px; background: var(--surface-2); color: var(--muted); }
.flag { color: var(--warn); }
.title { font-size: 15px; font-weight: 700; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skill { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.chip { display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px; border-radius: 4px; background: var(--surface-2); color: var(--muted); font-size: 11.5px; font-weight: 500; }
.chip.brand { background: #fff0e8; color: var(--brand); }
.chip.model { background: var(--primary-soft); color: var(--primary); }
.chip.warn { background: var(--warn-soft); color: var(--warn); }
.tools { position: relative; }
.menu { position: absolute; right: 0; top: 30px; z-index: 10; min-width: 200px; padding: 6px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-lg); }
.menu button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px; background: none; cursor: pointer; text-align: left; }
.menu button:hover:not(:disabled) { background: var(--hover); }
.menu button:disabled { opacity: .4; cursor: default; }
.menu .danger { color: var(--danger); }
</style>
