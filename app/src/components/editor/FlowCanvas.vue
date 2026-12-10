<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { LayoutGrid, Maximize, Minus, Play, Plus, RefreshCw, Signpost, Wrench } from 'lucide-vue-next';
import StepCard from './StepCard.vue';
import { useEditor } from '../../lib/editor';
import { CARD_W, afterIndex, autoLayout, bringToFront, mainSteps, resolveLayout, sendToBack, setPos, snap } from '../../lib/layout';
import { connect, errorsOf, indexOfId, kindOf, loopFixedBy, loopOfCheck, moveStep } from '../../lib/model';
import { toast } from '../../lib/toast';

const emit = defineEmits<{ select: [id: string]; pick: [target: { at: number } | { fixOf: string }]; remove: [id: string]; duplicate: [id: string]; addCase: [id: string]; background: [] }>();
const editor = useEditor();
const { draft, errors, selected, changed } = editor;

const canvas = ref<HTMLElement | null>(null);
const surface = ref<HTMLElement | null>(null);
const zoom = ref(1);
const pos = computed(() => resolveLayout(draft.value));
const main = computed(() => mainSteps(draft.value));
const sizes = reactive<Record<string, { w: number; h: number }>>({});
const size = (id: string) => sizes[id] ?? { w: CARD_W, h: 120 };
const triggerLabel = computed(() => (draft.value.input === 'merge-request' ? 'Merge request' : draft.value.input === 'text' ? 'Description' : 'Ticket'));

const bounds = computed(() => {
  const all = Object.entries(pos.value);
  if (!all.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = all.map(([, p]) => p.x);
  const ys = all.map(([, p]) => p.y);
  const right = Math.max(...all.map(([id, p]) => p.x + size(id).w));
  const bottom = Math.max(...all.map(([id, p]) => p.y + size(id).h));
  return { x: Math.min(...xs), y: Math.min(...ys), w: right - Math.min(...xs), h: bottom - Math.min(...ys) };
});
const area = computed(() => ({ w: Math.max(bounds.value.x + bounds.value.w + 900, 2400), h: Math.max(bounds.value.y + bounds.value.h + 700, 1600) }));

function measure() {
  surface.value?.querySelectorAll<HTMLElement>('[data-node]').forEach((el) => {
    const card = el.querySelector<HTMLElement>('.card');
    if (card) sizes[el.dataset.node!] = { w: card.offsetWidth, h: card.offsetHeight };
  });
}
watch(draft, () => nextTick(measure), { deep: true });
onMounted(() => nextTick(measure));

// ---- Arrows
const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const dy = Math.max(40, Math.abs(y2 - y1) / 2);
  return `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
};
const side = (x1: number, y1: number, x2: number, y2: number) => {
  const dx = Math.max(40, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
};
const start = computed(() => {
  const first = main.value[0];
  if (!first) return null;
  const p = pos.value[first.id];
  return { x: p.x + size(first.id).w / 2, y: p.y - 90 };
});
const nextEdges = computed(() => {
  const out: { key: string; d: string; mx: number; my: number; at: number }[] = [];
  if (start.value && main.value[0]) {
    const p = pos.value[main.value[0].id];
    const x2 = p.x + size(main.value[0].id).w / 2;
    out.push({ key: 'start', d: curve(start.value.x, start.value.y + 34, x2, p.y - 6), mx: (start.value.x + x2) / 2, my: (start.value.y + 34 + p.y) / 2, at: 0 });
  }
  main.value.forEach((a, i) => {
    const b = main.value[i + 1];
    if (!b) return;
    const pa = pos.value[a.id];
    const pb = pos.value[b.id];
    const x1 = pa.x + size(a.id).w / 2;
    const y1 = pa.y + size(a.id).h;
    const x2 = pb.x + size(b.id).w / 2;
    out.push({ key: `${a.id}>${b.id}`, d: curve(x1, y1 + 6, x2, pb.y - 6), mx: (x1 + x2) / 2, my: (y1 + pb.y) / 2, at: indexOfId(draft.value, b.id) });
  });
  return out;
});
const failEdges = computed(() => draft.value.loops.flatMap((loop) => {
  const f = pos.value[loop.fix];
  if (!f || !loopFixedBy(draft.value, loop.fix)) return [];
  return loop.checks.filter((c) => pos.value[c]).map((c) => {
    const p = pos.value[c];
    const x1 = p.x + size(c).w;
    const y1 = p.y + size(c).h / 2;
    const y2 = f.y + size(loop.fix).h / 2;
    return { key: `${c}!${loop.fix}`, d: side(x1 + 6, y1, f.x - 6, y2), mx: (x1 + f.x) / 2, my: (y1 + y2) / 2, label: `if ${c} fails` };
  });
}));
const last = computed(() => {
  const s = main.value[main.value.length - 1];
  if (!s) return null;
  const p = pos.value[s.id];
  return { x: p.x + size(s.id).w / 2, y: p.y + size(s.id).h + 40 };
});

// ---- Pointer: move a card, draw an arrow from a handle, or pan the map.
type Gesture =
  | { kind: 'card'; id: string; x: number; y: number; from: { x: number; y: number }; moved: boolean }
  | { kind: 'link'; id: string; type: 'next' | 'fail'; x: number; y: number; moved: boolean }
  | { kind: 'pan'; x: number; y: number; left: number; top: number; moved: boolean };
let gesture: Gesture | null = null;
const dragging = ref<string | null>(null);
const link = ref<{ type: 'next' | 'fail'; x1: number; y1: number; x2: number; y2: number; target: string | null } | null>(null);

const toMap = (e: PointerEvent) => {
  const r = surface.value!.getBoundingClientRect();
  return { x: (e.clientX - r.left) / zoom.value, y: (e.clientY - r.top) / zoom.value };
};
function listen() {
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp, { once: true });
}
function pressCard(e: PointerEvent, id: string) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button, .menu, .handle')) return;
  e.stopPropagation();
  gesture = { kind: 'card', id, x: e.clientX, y: e.clientY, from: { ...pos.value[id] }, moved: false };
  listen();
}
function pressHandle(e: PointerEvent, id: string, type: 'next' | 'fail') {
  if (e.button !== 0) return;
  e.stopPropagation();
  const p = pos.value[id];
  const s = size(id);
  const [x1, y1] = type === 'next' ? [p.x + s.w / 2, p.y + s.h] : [p.x + s.w, p.y + s.h / 2];
  gesture = { kind: 'link', id, type, x: e.clientX, y: e.clientY, moved: false };
  link.value = { type, x1, y1, x2: x1, y2: y1, target: null };
  listen();
}
function pressMap(e: PointerEvent) {
  if (e.button !== 0 || !canvas.value) return;
  gesture = { kind: 'pan', x: e.clientX, y: e.clientY, left: canvas.value.scrollLeft, top: canvas.value.scrollTop, moved: false };
  listen();
}
function onMove(e: PointerEvent) {
  if (!gesture) return;
  if (!gesture.moved && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 4) return;
  gesture.moved = true;
  document.body.classList.add('grabbing');
  if (gesture.kind === 'pan' && canvas.value) {
    canvas.value.scrollLeft = gesture.left - (e.clientX - gesture.x);
    canvas.value.scrollTop = gesture.top - (e.clientY - gesture.y);
  } else if (gesture.kind === 'card') {
    dragging.value = gesture.id;
    setPos(draft.value, gesture.id, {
      x: Math.max(0, snap(gesture.from.x + (e.clientX - gesture.x) / zoom.value)),
      y: Math.max(100, snap(gesture.from.y + (e.clientY - gesture.y) / zoom.value)),
    });
  } else if (gesture.kind === 'link' && link.value) {
    const m = toMap(e);
    const over = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-node]')?.dataset.node ?? null;
    link.value = { ...link.value, x2: m.x, y2: m.y, target: over && over !== gesture.id ? over : null };
  }
}
function onUp() {
  window.removeEventListener('pointermove', onMove);
  document.body.classList.remove('grabbing');
  const g = gesture;
  gesture = null;
  dragging.value = null;
  if (!g) return;
  if (g.moved) {
    const swallow = (ev: MouseEvent) => ev.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  }
  if (g.kind === 'pan' && !g.moved) emit('background');
  if (g.kind === 'card' && g.moved) changed();
  if (g.kind === 'link') {
    const target = link.value?.target;
    link.value = null;
    if (target) (g.type === 'next' ? runAfter(g.id, target) : repairWith(g.id, target));
  }
}

// An arrow from A's bottom to B: B runs right after A.
function runAfter(a: string, b: string) {
  const d = draft.value;
  if (loopFixedBy(d, b)) d.loops = d.loops.filter((l) => l.fix !== b);
  moveStep(d, indexOfId(d, b), afterIndex(d, a));
  changed();
  toast(`${b} now runs right after ${a}`);
}
// An arrow from a check's side to B: B repairs that check when it fails.
function repairWith(check: string, b: string) {
  const d = draft.value;
  if (!d.steps.find((s) => s.id === check)?.verdict) return;
  const before = loopOfCheck(d, check)?.fix;
  connect(d, check, b);
  changed();
  const dropped = before && before !== b && !d.loops.some((l) => l.fix === before);
  toast(`If ${check} fails, ${b} fixes it${dropped ? `. ${before} is now a plain step` : ''}`);
}

function move(id: string, by: -1 | 1) {
  const list = main.value;
  const i = list.findIndex((s) => s.id === id);
  const target = list[i + by];
  if (!target) return;
  moveStep(draft.value, indexOfId(draft.value, id), by < 0 ? indexOfId(draft.value, target.id) : afterIndex(draft.value, target.id));
  changed();
}
function layer(id: string, front: boolean) {
  (front ? bringToFront : sendToBack)(draft.value, id);
  changed();
}
function tidy() {
  draft.value.layout = autoLayout(draft.value);
  changed();
  nextTick(center);
}
const loopOf = (fix: string) => draft.value.loops.find((l) => l.fix === fix);
function bump(fix: string, by: number) {
  const loop = loopOf(fix);
  if (!loop) return;
  loop.max = Math.min(5, Math.max(1, loop.max + by));
  changed();
}

// ---- Zoom and framing
function setZoom(value: number, at?: { x: number; y: number }) {
  const c = canvas.value;
  const next = Math.min(1.5, Math.max(0.3, +value.toFixed(2)));
  if (!c) return (zoom.value = next);
  const r = c.getBoundingClientRect();
  const px = at ? at.x - r.left : c.clientWidth / 2;
  const py = at ? at.y - r.top : c.clientHeight / 2;
  const mx = (c.scrollLeft + px) / zoom.value;
  const my = (c.scrollTop + py) / zoom.value;
  zoom.value = next;
  nextTick(() => {
    c.scrollLeft = mx * next - px;
    c.scrollTop = my * next - py;
  });
}
function onWheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  setZoom(zoom.value * (e.deltaY < 0 ? 1.1 : 0.9), { x: e.clientX, y: e.clientY });
}
async function center() {
  await nextTick();
  measure();
  await new Promise((r) => requestAnimationFrame(r));
  const c = canvas.value;
  if (!c) return;
  const b = bounds.value;
  const fit = Math.min(1, (c.clientWidth - 80) / Math.max(b.w + 600, 1));
  zoom.value = Math.max(0.6, +fit.toFixed(2));
  await nextTick();
  c.scrollLeft = (b.x + b.w / 2) * zoom.value - c.clientWidth / 2;
  c.scrollTop = Math.max(0, (b.y - 130) * zoom.value);
}
defineExpose({ center });
onUnmounted(() => window.removeEventListener('pointermove', onMove));
</script>

<template>
  <div class="wrap">
  <main ref="canvas" class="canvas" @wheel="onWheel" @pointerdown.self="pressMap">
    <div class="sizer" :style="{ width: `${area.w * zoom}px`, height: `${area.h * zoom}px` }" @pointerdown.self="pressMap">
      <div ref="surface" class="surface" :style="{ width: `${area.w}px`, height: `${area.h}px`, transform: `scale(${zoom})` }" @pointerdown.self="pressMap">
        <svg class="edges" :width="area.w" :height="area.h" aria-hidden="true">
          <defs>
            <marker id="arrow-next" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="m-next" /></marker>
            <marker id="arrow-fail" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="m-fail" /></marker>
          </defs>
          <path v-for="e in nextEdges" :key="e.key" :d="e.d" class="next" marker-end="url(#arrow-next)" />
          <path v-for="e in failEdges" :key="e.key" :d="e.d" class="fail" marker-end="url(#arrow-fail)" />
          <path v-if="link" :d="link.type === 'next' ? curve(link.x1, link.y1, link.x2, link.y2) : side(link.x1, link.y1, link.x2, link.y2)" class="drawing" :class="link.type" />
        </svg>

        <div v-if="start" class="start" :style="{ left: `${start.x}px`, top: `${start.y}px` }"><Play :size="14" />{{ triggerLabel }} given to <code>/forge:run</code></div>
        <button v-for="e in nextEdges" :key="`+${e.key}`" class="plus" title="Add a step here" :style="{ left: `${e.mx}px`, top: `${e.my}px` }" @click="emit('pick', { at: e.at })"><Plus :size="14" /></button>
        <span v-for="e in failEdges" :key="`l${e.key}`" class="fails" :style="{ left: `${e.mx}px`, top: `${e.my}px` }">{{ e.label }}</span>
        <button v-if="last" class="plus end" title="Add a step at the end" :style="{ left: `${last.x}px`, top: `${last.y}px` }" @click="emit('pick', { at: draft.steps.length })"><Plus :size="14" /></button>

        <div v-for="(step, i) in draft.steps" :key="step.id" class="node" :class="{ dragging: dragging === step.id, linked: link?.target === step.id, selected: selected === step.id }"
          :data-node="step.id" :style="{ left: `${pos[step.id].x}px`, top: `${pos[step.id].y}px`, zIndex: pos[step.id].z }" @pointerdown="pressCard($event, step.id)">
          <div v-if="step.rules?.length" class="cases">
            <button v-for="(rule, j) in step.rules" :key="j" class="case" @click="emit('select', step.id)">
              <span class="k"><Signpost :size="13" />If, after this step</span>
              <span class="if">{{ rule.if?.trim() || 'Describe the situation…' }}</span>
              <span class="then">{{ rule.then === 'switch' ? `Switch to ${rule.workflow}${rule.ask === false ? '' : ' · asks you'}` : 'Stop and tell me' }}</span>
            </button>
          </div>
          <StepCard :step="step" :number="i + 1" :kind="kindOf(draft, step)" :selected="selected === step.id" :issues="errorsOf(errors, step.id).length"
            :trigger="main[0]?.id === step.id ? triggerLabel : undefined" :first="main[0]?.id === step.id || !!loopFixedBy(draft, step.id)" :last="main.at(-1)?.id === step.id || !!loopFixedBy(draft, step.id)"
            @select="emit('select', step.id)" @up="move(step.id, -1)" @down="move(step.id, 1)" @duplicate="emit('duplicate', step.id)" @remove="emit('remove', step.id)"
            @add-case="emit('addCase', step.id)" @front="layer(step.id, true)" @back="layer(step.id, false)" />
          <span v-if="!loopFixedBy(draft, step.id)" class="handle next" title="Drag to the step that runs next" @pointerdown="pressHandle($event, step.id, 'next')" />
          <span v-if="step.verdict" class="handle fail" title="Drag to the step that fixes this check when it fails" @pointerdown="pressHandle($event, step.id, 'fail')" />
          <button v-if="step.verdict && !loopOfCheck(draft, step.id)" class="if-fails" @click="emit('pick', { fixOf: step.id })"><Wrench :size="14" />If it fails…</button>
          <div v-if="loopFixedBy(draft, step.id)" class="retry">
            <RefreshCw :size="14" />then re-check, at most
            <button aria-label="Fewer" @click="bump(step.id, -1)"><Minus :size="12" /></button>
            <strong>{{ loopOf(step.id)?.max }}</strong>
            <button aria-label="More" @click="bump(step.id, 1)"><Plus :size="12" /></button>
          </div>
        </div>

        <div v-if="!draft.steps.length" class="empty-flow">
          <h2>No steps yet</h2>
          <p class="muted">Add the first step, or start from a template in the settings.</p>
          <button class="btn primary" @click="emit('pick', { at: 0 })"><Plus :size="16" />Add a step</button>
        </div>
      </div>
    </div>
  </main>

    <div class="tools">
      <button aria-label="Zoom out" @click="setZoom(zoom - 0.1)"><Minus :size="16" /></button>
      <span>{{ Math.round(zoom * 100) }}%</span>
      <button aria-label="Zoom in" @click="setZoom(zoom + 0.1)"><Plus :size="16" /></button>
      <button title="Fit the workflow on screen" aria-label="Fit" @click="center"><Maximize :size="16" /></button>
      <button title="Put every card back in a tidy column" class="tidy" @click="tidy"><LayoutGrid :size="16" />Tidy up</button>
    </div>
    <p class="help">Drag a card to place it · drag its <b class="dot n" /> dot to the step that runs next · drag a check's <b class="dot f" /> dot to the step that fixes it · Ctrl + wheel to zoom</p>
  </div>
</template>

<style scoped>
.wrap { position: relative; flex: 1; display: flex; min-width: 0; }
.canvas { position: relative; flex: 1; overflow: auto; background-color: var(--canvas); background-image: radial-gradient(var(--border-strong) 1px, transparent 1px); background-size: 20px 20px; cursor: default; }
.sizer { position: relative; }
.surface { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
.edges { position: absolute; inset: 0; overflow: visible; pointer-events: none; }
.edges path { fill: none; stroke-width: 1.6; }
.edges .next { stroke: var(--border-strong); stroke-width: 2; }
.edges .fail { stroke: var(--danger); stroke-dasharray: 6 4; }
.edges .drawing { stroke-width: 2.5; stroke-dasharray: 6 4; }
.edges .drawing.next { stroke: var(--primary); }
.edges .drawing.fail { stroke: var(--danger); }
.m-next { fill: var(--border-strong); }
.m-fail { fill: var(--danger); }
.start { position: absolute; z-index: 2; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; transform: translateX(-50%); border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); font-size: 13px; white-space: nowrap; box-shadow: var(--shadow); }
.plus { position: absolute; z-index: 3000; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; transform: translate(-50%, -50%); border: 1px solid var(--border-strong); border-radius: 50%; background: var(--surface); color: var(--primary); cursor: pointer; opacity: .85; }
.plus:hover { background: var(--primary); border-color: var(--primary); color: #fff; opacity: 1; }
.plus.end { transform: translate(-50%, 0); }
.fails { position: absolute; z-index: 2; transform: translate(-50%, -140%); padding: 1px 6px; border-radius: 4px; background: var(--canvas); color: var(--danger); font-size: 12px; font-weight: 600; white-space: nowrap; pointer-events: none; }
.node { position: absolute; width: max-content; cursor: grab; touch-action: none; }
.node.dragging { z-index: 4000 !important; cursor: grabbing; }
.node:has(.menu) { z-index: 3500 !important; }
.node.dragging :deep(.card) { box-shadow: var(--shadow-lg); transform: rotate(.6deg); }
.node.linked :deep(.card) { outline: 3px solid var(--primary); outline-offset: 3px; }
.handle { position: absolute; width: 14px; height: 14px; border: 2px solid var(--surface); border-radius: 50%; cursor: crosshair; opacity: 0; transition: opacity .12s, transform .12s; box-shadow: 0 0 0 1px var(--border-strong); }
.handle.next { left: 50%; top: 100%; transform: translate(-50%, -50%); background: var(--primary); }
.handle.fail { left: 100%; top: 50%; transform: translate(-50%, -50%); background: var(--danger); }
.node:hover .handle, .node.selected .handle { opacity: 1; }
.handle:hover { transform: translate(-50%, -50%) scale(1.3); }
.cases { position: absolute; right: calc(100% + 32px); top: 0; display: flex; flex-direction: column; gap: 8px; }
.case { position: relative; display: flex; flex-direction: column; gap: 2px; width: 260px; padding: 10px 12px; border: 1px dashed var(--warn); border-radius: 6px; background: var(--warn-soft); text-align: left; cursor: pointer; font-size: 13px; }
.case::after { content: ''; position: absolute; top: 28px; right: -29px; width: 28px; border-top: 2px dashed var(--warn); }
.case::before { content: ''; position: absolute; top: 24px; right: -33px; width: 8px; height: 8px; border-radius: 50%; background: var(--warn); }
.case .k { display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--warn); }
.case .then { font-weight: 600; color: var(--warn); }
.if-fails { position: absolute; left: calc(100% + 20px); top: 50%; transform: translateY(-50%); display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: 1px dashed var(--border-strong); border-radius: 999px; background: var(--surface); color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 13px; }
.if-fails:hover { border-color: var(--danger); color: var(--danger); }
.retry { position: absolute; left: 50%; top: calc(100% + 10px); transform: translateX(-50%); display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px dashed var(--primary); border-radius: 999px; background: var(--surface); color: var(--primary); font-size: 12.5px; white-space: nowrap; }
.retry button { display: grid; place-items: center; width: 20px; height: 20px; border: 0; border-radius: 4px; background: var(--primary-soft); color: var(--primary); cursor: pointer; }
.tools { position: absolute; left: 16px; bottom: 16px; z-index: 10; display: flex; align-items: center; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); box-shadow: var(--shadow); }
.tools button { display: grid; place-items: center; height: 32px; min-width: 32px; padding: 0 6px; border: 0; background: none; cursor: pointer; }
.tools .tidy { display: flex; gap: 6px; padding: 0 10px; border-left: 1px solid var(--border); font-size: 13px; }
.tools button:hover { background: var(--hover); }
.tools span { min-width: 48px; text-align: center; font-size: 13px; border-left: 1px solid var(--border); border-right: 1px solid var(--border); line-height: 32px; }
.help { position: absolute; right: 16px; bottom: 16px; z-index: 10; margin: 0; padding: 6px 12px; border-radius: 6px; background: var(--surface); box-shadow: var(--shadow); color: var(--muted); font-size: 12px; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; vertical-align: middle; }
.dot.n { background: var(--primary); } .dot.f { background: var(--danger); }
.empty-flow { position: absolute; left: 50%; top: 160px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
.empty-flow p { margin: 0; }
:global(body.grabbing), :global(body.grabbing *) { cursor: grabbing !important; user-select: none !important; }
</style>
