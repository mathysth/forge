<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Code, Maximize, Minus, Moon, Pencil, Play, Plus, Puzzle, RefreshCw, Settings2, Signpost, Sun, TriangleAlert, Wrench } from 'lucide-vue-next';
import CopyDialog from '../components/CopyDialog.vue';
import Modal from '../components/Modal.vue';
import NewWorkflowDialog from '../components/NewWorkflowDialog.vue';
import SkillPicker from '../components/SkillPicker.vue';
import SkillReader from '../components/SkillReader.vue';
import Toggle from '../components/Toggle.vue';
import IssuesPanel from '../components/editor/IssuesPanel.vue';
import StepCard from '../components/editor/StepCard.vue';
import StepPanel from '../components/editor/StepPanel.vue';
import WorkflowPanel from '../components/editor/WorkflowPanel.vue';
import { api } from '../lib/api';
import { createEditor, provideEditor } from '../lib/editor';
import { downloadWorkflow } from '../lib/files';
import { addFixStep, clean, duplicateStep, errorsOf, indexOfId, insertStep, kindOf, loopFixedBy, loopOfCheck, moveStep, newRule, removeStep } from '../lib/model';
import { useAppState } from '../lib/state';
import { useTheme } from '../lib/theme';
import { toast } from '../lib/toast';
import type { InputValue, Step } from '../lib/types';

const props = defineProps<{ name: string }>();
const route = useRoute();
const router = useRouter();
const { state, applyWorkflows } = useAppState();
const { theme, toggle: toggleTheme } = useTheme();
const editor = createEditor(state);
provideEditor(editor);
const { draft, fileName, current, errors, dirty, selected, changed } = editor;

const panel = ref<'step' | 'settings' | 'issues' | null>(null);
const missing = ref(false);
const zoom = ref(1);
const picking = ref<{ at: number } | { fixOf: string } | null>(null);
const reading = ref<string | null>(null);
const showJson = ref(false);
const duplicating = ref(false);
const copying = ref(false);
const stepPanel = ref<InstanceType<typeof StepPanel>>();

function load() {
  const existing = state.value?.workflows.find((w) => w.name === props.name);
  if (route.query.new) {
    const preset = state.value?.presets.find((p) => p.id === route.query.preset);
    editor.open({ ...(preset?.workflow ?? { steps: [], loops: [] }), input: (route.query.input as InputValue) || 'ticket' }, props.name, false);
    panel.value = preset ? null : 'settings';
  } else if (existing) {
    editor.open(existing.workflow, existing.name, true);
    panel.value = null;
  } else missing.value = true;
}
watch(() => [props.name, route.query.new], load, { immediate: true });

// ---- The canvas: one row per main step; a fix step hangs on the side of the last check it repairs.
interface Row { step: Step; index: number; fix?: { step: Step; index: number; checks: string[]; loopId: string } }
const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  draft.value.steps.forEach((step, index) => {
    const loop = loopFixedBy(draft.value, step.id);
    const anchor = loop ? out.find((r) => r.step.id === loop.checks[loop.checks.length - 1]) : undefined;
    if (loop && anchor) anchor.fix = { step, index, checks: loop.checks, loopId: loop.id };
    else out.push({ step, index });
  });
  return out;
});
const after = (row: Row) => (row.fix ? row.fix.index : row.index) + 1;
const selectedStep = computed(() => draft.value.steps.find((s) => s.id === selected.value) ?? null);
const loopOf = (id: string) => draft.value.loops.find((l) => l.id === id);
const triggerLabel = computed(() => (draft.value.input === 'merge-request' ? 'Merge request' : 'Ticket'));

function select(id: string) {
  selected.value = id;
  panel.value = 'step';
}
function closePanel() {
  panel.value = null;
  selected.value = null;
}

function add(at: number, skill: string) {
  const step = insertStep(draft.value, at, skill, editor.skills.value);
  changed();
  toast(`Added ${step.id}${step.verdict ? ' as a check' : ''}. Click the card to change its settings.`);
}
function onPick(name: string) {
  const target = picking.value;
  picking.value = null;
  if (!target) return;
  if ('at' in target) return add(target.at, name);
  const fix = addFixStep(draft.value, target.fixOf, name);
  changed();
  toast(`If ${target.fixOf} fails, ${fix.id} gets its report, fixes, then ${target.fixOf} runs again`);
}
function remove(id: string) {
  removeStep(draft.value, indexOfId(draft.value, id));
  if (selected.value === id) closePanel();
  changed();
}
function duplicate(id: string) {
  const copy = duplicateStep(draft.value, indexOfId(draft.value, id));
  changed();
  select(copy.id);
}
function move(row: Row, by: -1 | 1) {
  const i = rows.value.indexOf(row);
  const target = rows.value[i + by];
  if (!target) return;
  moveStep(draft.value, row.index, by < 0 ? target.index : after(target));
  changed();
}
async function addCase(id: string) {
  select(id);
  await new Promise((r) => requestAnimationFrame(r));
  if (stepPanel.value) stepPanel.value.addCase();
  else {
    const step = draft.value.steps.find((s) => s.id === id)!;
    step.rules = [...(step.rules || []), newRule(editor.otherWorkflows.value)];
    changed();
  }
}

// ---- Drag a card onto a "+" to move it there.
const dragging = ref<number | null>(null);
const dropAt = ref<number | null>(null);
function drop(at: number) {
  if (dragging.value !== null) {
    moveStep(draft.value, dragging.value, at);
    changed();
  }
  dragging.value = dropAt.value = null;
}

// ---- Save
const canSave = computed(() => !errors.value.length && draft.value.steps.length > 0 && /^[a-z][a-z0-9-]{0,39}$/.test(fileName.value));
async function save() {
  if (!canSave.value) {
    panel.value = 'issues';
    return;
  }
  try {
    const answer = await api.save(fileName.value, clean(draft.value), current.value ?? undefined);
    applyWorkflows(answer);
    const renamed = current.value !== fileName.value;
    current.value = fileName.value;
    dirty.value = false;
    toast(`Saved .forge/workflows/${fileName.value}.json`);
    if (renamed || route.query.new) router.replace(`/workflows/${fileName.value}`);
  } catch (err) {
    errors.value = [(err as Error).message];
    panel.value = 'issues';
  }
}
const isDefault = computed(() => !!current.value && state.value?.default === current.value);
async function makeDefault() {
  if (!current.value) return;
  try {
    applyWorkflows(await api.setDefault(current.value));
    toast(`${current.value} is now the default workflow`);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}
async function duplicateWorkflow(name: string, input: InputValue) {
  try {
    applyWorkflows(await api.save(name, { ...clean(draft.value), input }));
    duplicating.value = false;
    dirty.value = false;
    router.push(`/workflows/${name}`);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}
async function deleteWorkflow() {
  if (!current.value || !confirm(`Delete the workflow "${current.value}"? Its file is removed.`)) return;
  try {
    applyWorkflows(await api.remove(current.value));
    toast(`Deleted ${current.value}`);
    dirty.value = false;
    router.push('/workflows');
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}
function exportIt() {
  downloadWorkflow(fileName.value || 'workflow', clean(draft.value));
  toast(`${fileName.value}.json downloaded. To install it: forge add ${fileName.value}.json, or Import`);
}

const status = computed(() => {
  if (!draft.value.steps.length) return 'empty';
  if (errors.value.length) return `${errors.value.length} issue${errors.value.length > 1 ? 's' : ''}`;
  if (dirty.value) return current.value ? 'unsaved changes' : 'not saved yet';
  return 'saved';
});

const onKey = (e: KeyboardEvent) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
};
const onUnload = (e: BeforeUnloadEvent) => dirty.value && e.preventDefault();
onMounted(() => {
  document.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onUnload);
});
onUnmounted(() => {
  document.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', onUnload);
});
onBeforeRouteLeave((to) => !dirty.value || to.path === `/workflows/${fileName.value}` || confirm('Discard the unsaved changes of this workflow?'));
</script>

<template>
  <div class="editor">
    <header class="bar">
      <RouterLink to="/workflows" class="back" aria-label="Back to workflows"><ArrowLeft :size="20" /></RouterLink>
      <button class="title" title="Workflow settings" @click="panel = 'settings'">
        <span class="name">{{ draft.name || fileName || 'untitled' }} <Pencil :size="14" /></span>
        <span class="sub"><span class="mono">{{ fileName }}.json</span> · {{ status }}</span>
      </button>
      <RouterLink to="/workflows" class="logo"><span class="dash">_</span>forge</RouterLink>
      <div class="right">
        <label class="default" :title="current ? 'Used when several workflows fit and you do not pass --workflow' : 'Save it first'">
          <Toggle :model-value="isDefault" :disabled="!current || isDefault" label="Default workflow" @update:model-value="makeDefault" />
          <span>{{ isDefault ? 'Default' : 'Not default' }}</span>
        </label>
        <button class="btn save" :class="canSave ? 'primary' : 'fix'" @click="save">{{ canSave ? (dirty ? 'Save' : 'Saved') : errors.length ? 'Fix to save' : 'Save' }}</button>
      </div>
    </header>

    <div class="body">
      <nav class="rail">
        <button :class="{ on: panel === 'issues' }" title="Issues" @click="panel = panel === 'issues' ? null : 'issues'">
          <TriangleAlert :size="22" /><span v-if="errors.length" class="count">{{ errors.length }}</span>
        </button>
        <button :class="{ on: panel === 'settings' }" title="Workflow settings" @click="panel = panel === 'settings' ? null : 'settings'"><Settings2 :size="22" /></button>
        <button title="Add a step" @click="picking = { at: draft.steps.length }"><Puzzle :size="22" /></button>
        <button title="See the JSON" @click="showJson = true"><Code :size="22" /></button>
        <span class="spacer" />
        <button :title="theme === 'light' ? 'Dark mode' : 'Light mode'" @click="toggleTheme"><Moon v-if="theme === 'light'" :size="22" /><Sun v-else :size="22" /></button>
      </nav>

      <main class="canvas" @click.self="closePanel">
        <div v-if="missing" class="empty">
          <h2>No workflow named {{ name }}</h2>
          <RouterLink to="/workflows" class="btn">Back to workflows</RouterLink>
        </div>
        <div v-else class="flow" :style="{ transform: `scale(${zoom})` }" @click.self="closePanel">
          <div class="start"><Play :size="14" />{{ triggerLabel }} given to <code>/forge:run</code></div>
          <div class="link" :class="{ drop: dropAt === 0 }" @dragover.prevent="dropAt = 0" @dragleave="dropAt = null" @drop="drop(0)">
            <button class="plus" title="Add a step here" @click="picking = { at: 0 }"><Plus :size="14" /></button>
          </div>

          <template v-for="(row, r) in rows" :key="row.step.id">
            <div class="row">
              <div class="side left">
                <button v-for="(rule, j) in row.step.rules || []" :key="j" class="case" @click="select(row.step.id)">
                  <span class="k"><Signpost :size="13" />If, after this step</span>
                  <span class="if">{{ rule.if?.trim() || 'Describe the situation…' }}</span>
                  <span class="then">{{ rule.then === 'switch' ? `Switch to ${rule.workflow}${rule.ask === false ? '' : ' · asks you'}` : 'Stop and tell me' }}</span>
                </button>
              </div>
              <div draggable="true" @dragstart="dragging = row.index" @dragend="dragging = dropAt = null">
                <StepCard :step="row.step" :number="row.index + 1" :kind="kindOf(draft, row.step)" :selected="selected === row.step.id"
                  :issues="errorsOf(errors, row.step.id).length" :trigger="r === 0 ? triggerLabel : undefined" :first="r === 0" :last="r === rows.length - 1"
                  @select="select(row.step.id)" @up="move(row, -1)" @down="move(row, 1)" @duplicate="duplicate(row.step.id)" @remove="remove(row.step.id)" @add-case="addCase(row.step.id)" />
              </div>
              <div class="side right">
                <template v-if="row.fix">
                  <div class="branch">
                    <span class="fails">if {{ row.fix.checks.join(' or ') }} fails</span>
                  </div>
                  <div class="fix-col">
                    <StepCard :step="row.fix.step" :number="row.fix.index + 1" kind="fix" :selected="selected === row.fix.step.id"
                      :issues="errorsOf(errors, row.fix.step.id).length" first last
                      @select="select(row.fix.step.id)" @duplicate="duplicate(row.fix.step.id)" @remove="remove(row.fix.step.id)" @add-case="addCase(row.fix.step.id)" />
                    <div class="retry">
                      <RefreshCw :size="14" />then re-check, at most
                      <button aria-label="Fewer" @click="loopOf(row.fix.loopId) && ((loopOf(row.fix.loopId)!.max = Math.max(1, loopOf(row.fix.loopId)!.max - 1)), changed())"><Minus :size="12" /></button>
                      <strong>{{ loopOf(row.fix.loopId)?.max }}</strong>
                      <button aria-label="More" @click="loopOf(row.fix.loopId) && ((loopOf(row.fix.loopId)!.max = Math.min(5, loopOf(row.fix.loopId)!.max + 1)), changed())"><Plus :size="12" /></button>
                    </div>
                  </div>
                </template>
                <span v-else-if="row.step.verdict && loopOfCheck(draft, row.step.id)" class="retried"><RefreshCw :size="13" />fixed by {{ loopOfCheck(draft, row.step.id)!.fix }}</span>
                <button v-else-if="row.step.verdict" class="if-fails" @click="picking = { fixOf: row.step.id }"><Wrench :size="14" />If it fails…</button>
              </div>
            </div>
            <div class="link" :class="{ drop: dropAt === after(row) }" @dragover.prevent="dropAt = after(row)" @dragleave="dropAt = null" @drop="drop(after(row))">
              <button class="plus" title="Add a step here" @click="picking = { at: after(row) }"><Plus :size="14" /></button>
            </div>
          </template>

          <div v-if="!rows.length" class="empty-flow">
            <h2>No steps yet</h2>
            <p class="muted">Add the first step with <strong>+</strong>, or start from a template in the settings.</p>
            <button class="btn primary" @click="picking = { at: 0 }"><Plus :size="16" />Add a step</button>
          </div>
        </div>

        <div class="zoom">
          <button aria-label="Zoom out" @click="zoom = Math.max(0.5, +(zoom - 0.1).toFixed(1))"><Minus :size="16" /></button>
          <span>{{ Math.round(zoom * 100) }}%</span>
          <button aria-label="Zoom in" @click="zoom = Math.min(1.5, +(zoom + 0.1).toFixed(1))"><Plus :size="16" /></button>
          <button aria-label="Reset zoom" @click="zoom = 1"><Maximize :size="16" /></button>
        </div>
      </main>

      <StepPanel v-if="panel === 'step' && selectedStep" ref="stepPanel" :key="selectedStep.id" :step="selectedStep"
        @close="closePanel" @duplicate="duplicate(selectedStep.id)" @remove="remove(selectedStep.id)" />
      <WorkflowPanel v-else-if="panel === 'settings'" @close="panel = null" @duplicate="duplicating = true" @copy="copying = true" @export="exportIt" @remove="deleteWorkflow" />
      <IssuesPanel v-else-if="panel === 'issues'" @close="panel = null" @select="select" />
    </div>

    <SkillPicker v-if="picking" :skills="editor.skills.value" :title="'fixOf' in picking ? `If ${picking.fixOf} fails, run…` : 'Add a step running…'"
      :prefer="'fixOf' in picking ? /fix|retours|feedback|address|correct/ : undefined" @pick="onPick" @read="(n) => (reading = n)" @close="picking = null" />
    <SkillReader v-if="reading" :name="reading" @close="reading = null" />
    <Modal v-if="showJson" :title="`.forge/workflows/${fileName}.json`" wide @close="showJson = false">
      <pre class="json">{{ JSON.stringify(clean(draft), null, 2) }}</pre>
    </Modal>
    <NewWorkflowDialog v-if="duplicating && state" :existing="state.workflows.map((w) => w.name)" :presets="[]" :source="{ name: fileName, input: draft.input }"
      @create="duplicateWorkflow" @close="duplicating = false" />
    <CopyDialog v-if="copying && state" :name="fileName" :workflow="clean(draft)" :folders="state.folders" @close="copying = false" />
  </div>
</template>

<style scoped>
.editor { display: flex; flex-direction: column; height: 100vh; }
.bar { display: grid; grid-template-columns: auto 1fr auto 1fr; align-items: center; gap: 14px; height: 60px; padding: 0 14px; background: var(--bar); color: #fff; }
.back { display: grid; place-items: center; width: 40px; height: 40px; border: 1px solid #555; border-radius: 6px; }
.back:hover { background: #3a3a3a; }
.title { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; border: 0; background: none; color: #fff; cursor: pointer; text-align: left; }
.title .name { display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 15px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.title .sub { font-size: 12.5px; color: #cfcfcf; }
.logo { font-size: 22px; font-weight: 800; letter-spacing: -.02em; color: #fff; }
.dash { color: var(--brand); }
.right { display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
.default { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border-radius: 999px; background: #3a3a3a; font-size: 13px; cursor: pointer; }
.save { min-width: 110px; font-weight: 600; }
.save.fix { background: #e8e8e8; border-color: #e8e8e8; color: #6b6b6b; }
.body { flex: 1; display: flex; min-height: 0; }
.rail { display: flex; flex-direction: column; align-items: center; gap: 6px; width: 56px; padding: 10px 0; border-right: 1px solid var(--border); background: var(--surface); }
.rail button { position: relative; display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 8px; background: none; cursor: pointer; }
.rail button:hover, .rail button.on { background: var(--hover); }
.rail button.on { color: var(--primary); }
.count { position: absolute; top: 0; right: -2px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; background: #f2c94c; color: #201515; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.canvas { position: relative; flex: 1; overflow: auto; background-color: var(--canvas); background-image: radial-gradient(var(--border-strong) 1px, transparent 1px); background-size: 20px 20px; }
.flow { display: flex; flex-direction: column; align-items: center; padding: 40px 40px 120px; transform-origin: top center; min-width: max-content; }
.start { display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); font-size: 13px; box-shadow: var(--shadow); }
.link { position: relative; display: flex; justify-content: center; width: 420px; height: 52px; }
.link::before { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; border-left: 1px dashed var(--border-strong); }
.link.drop::before { border-left: 3px solid var(--primary); }
.plus { position: relative; align-self: center; display: grid; place-items: center; width: 22px; height: 22px; border: 0; border-radius: 4px; background: transparent; color: var(--primary); cursor: pointer; }
.plus:hover, .link.drop .plus { background: var(--primary); color: #fff; }
.row { display: grid; grid-template-columns: 1fr auto 1fr; align-items: flex-start; gap: 0; width: 100%; }
.side { display: flex; min-width: 600px; }
.side.left { justify-content: flex-end; flex-direction: column; align-items: flex-end; gap: 8px; padding-right: 28px; }
.side.right { align-items: flex-start; padding-left: 0; }
.case { display: flex; flex-direction: column; gap: 2px; width: 260px; padding: 10px 12px; border: 1px dashed var(--warn); border-radius: 6px; background: var(--warn-soft); text-align: left; cursor: pointer; font-size: 13px; }
.case .k { display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--warn); }
.case .then { font-weight: 600; color: var(--warn); }
.branch { display: flex; align-items: center; width: 150px; height: 74px; }
.fails { position: relative; width: 100%; padding-bottom: 6px; border-bottom: 2px solid var(--danger); color: var(--danger); font-size: 12px; font-weight: 600; text-align: center; }
.fix-col { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.retry { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px dashed var(--primary); border-radius: 999px; background: var(--surface); color: var(--primary); font-size: 12.5px; }
.retry button { display: grid; place-items: center; width: 20px; height: 20px; border: 0; border-radius: 4px; background: var(--primary-soft); color: var(--primary); cursor: pointer; }
.if-fails, .retried { display: flex; align-items: center; gap: 6px; margin: 26px 0 0 18px; font-size: 13px; }
.if-fails { height: 30px; padding: 0 12px; border: 1px dashed var(--border-strong); border-radius: 999px; background: var(--surface); color: var(--muted); cursor: pointer; }
.if-fails:hover { border-color: var(--danger); color: var(--danger); }
.retried { color: var(--primary); }
.zoom { position: fixed; left: 72px; bottom: 16px; display: flex; align-items: center; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); box-shadow: var(--shadow); }
.zoom button { display: grid; place-items: center; width: 32px; height: 32px; border: 0; background: none; cursor: pointer; }
.zoom button:hover { background: var(--hover); }
.zoom span { min-width: 48px; text-align: center; font-size: 13px; border-left: 1px solid var(--border); border-right: 1px solid var(--border); line-height: 32px; }
.empty, .empty-flow { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 60px; text-align: center; }
.empty-flow p { margin: 0; }
.json { margin: 0; font-size: 12.5px; white-space: pre-wrap; }
</style>
