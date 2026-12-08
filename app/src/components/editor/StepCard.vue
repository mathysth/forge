<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDown, ArrowUp, Bot, Cpu, Gauge, Copy, Ellipsis, MessageSquare, Pause, ShieldCheck, Signpost, Sparkles, Trash2, TriangleAlert, Wrench, Zap } from 'lucide-vue-next';
import type { StepKind } from '../../lib/model';
import type { Step } from '../../lib/types';

const props = defineProps<{ step: Step; number: number; kind: StepKind; selected: boolean; issues: number; trigger?: string; first?: boolean; last?: boolean }>();
const emit = defineEmits<{ select: []; up: []; down: []; duplicate: []; remove: []; addCase: [] }>();
const menu = ref(false);
const icon = computed(() => ({ work: Zap, fresh: Sparkles, check: ShieldCheck, fix: Wrench })[props.kind]);
</script>

<template>
  <div class="card" :class="[kind, { selected }]" role="button" tabindex="0" @click="emit('select')" @keydown.enter="emit('select')">
    <div class="tile">
      <component :is="icon" :size="22" />
      <TriangleAlert v-if="issues" :size="16" class="flag" />
    </div>
    <div class="body">
      <span v-if="trigger" class="badge brand">{{ trigger }}</span>
      <div class="title">{{ number }}. {{ step.id || 'untitled' }}</div>
      <code class="skill">{{ step.skill || 'Choose a skill' }}</code>
      <div class="chips">
        <span v-if="step.verdict" class="badge ok"><ShieldCheck :size="13" />Check</span>
        <span v-if="step.context === 'fresh' || step.model || step.effort" class="badge primary"><Bot :size="13" />Fresh agent</span>
        <span v-if="step.model" class="badge"><Cpu :size="13" />{{ step.model }}</span>
        <span v-if="step.effort" class="badge"><Gauge :size="13" />{{ step.effort }}</span>
        <span v-if="step.stop === 'always'" class="badge warn"><Pause :size="13" />Waits for you</span>
        <span v-else-if="step.stop === 'if-questions'" class="badge">May ask you</span>
        <span v-if="step.when === 'runtime'" class="badge">Needs running app</span>
        <span v-if="step.rules?.length" class="badge"><Signpost :size="13" />{{ step.rules.length }} special case{{ step.rules.length > 1 ? 's' : '' }}</span>
      </div>
    </div>
    <div class="tools" @click.stop>
      <MessageSquare v-if="step.notes?.trim()" :size="18" class="muted" title="Has notes" />
      <button class="btn ghost icon sm" aria-label="Step actions" @click="menu = !menu"><Ellipsis :size="18" /></button>
      <div v-if="menu" class="menu" @mouseleave="menu = false">
        <button :disabled="first" @click="(menu = false), emit('up')"><ArrowUp :size="15" />Move up</button>
        <button :disabled="last" @click="(menu = false), emit('down')"><ArrowDown :size="15" />Move down</button>
        <button @click="(menu = false), emit('duplicate')"><Copy :size="15" />Duplicate</button>
        <button @click="(menu = false), emit('addCase')"><Signpost :size="15" />Add a special case</button>
        <button class="danger" @click="(menu = false), emit('remove')"><Trash2 :size="15" />Delete</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.card { position: relative; display: flex; align-items: flex-start; gap: 14px; width: 420px; padding: 14px 12px 14px 14px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); box-shadow: var(--shadow); cursor: pointer; }
.card:hover { border-color: var(--primary); }
.card.selected { border: 2px solid var(--primary); padding: 13px 11px 13px 13px; background: var(--primary-soft); box-shadow: 0 6px 16px rgb(105 91 232 / 18%); }
.tile { position: relative; display: grid; place-items: center; width: 44px; height: 44px; flex: none; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--brand); }
.fresh .tile { color: var(--primary); }
.check .tile { color: var(--ok); }
.fix .tile { color: var(--warn); }
.flag { position: absolute; top: -8px; right: -8px; color: var(--text); fill: var(--warn-soft); }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.body .badge { align-self: flex-start; height: 18px; font-size: 11px; font-weight: 600; }
.title { font-size: 16px; line-height: 1.3; }
.skill { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.chips:empty { display: none; }
.tools { position: relative; display: flex; align-items: center; gap: 4px; }
.menu { position: absolute; right: 0; top: 34px; z-index: 10; min-width: 200px; padding: 6px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-lg); }
.menu button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px; background: none; cursor: pointer; text-align: left; }
.menu button:hover:not(:disabled) { background: var(--hover); }
.menu button:disabled { opacity: .4; cursor: default; }
.menu .danger { color: var(--danger); }
</style>
