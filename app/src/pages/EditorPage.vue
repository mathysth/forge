<script setup lang="ts">
import { ask } from '../lib/confirm';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { ArrowLeft, CircleCheck, Code, Info, Moon, Pencil, Plus, RefreshCw, Settings2, Sun, TriangleAlert } from 'lucide-vue-next';
import CopyDialog from '../components/CopyDialog.vue';
import Modal from '../components/Modal.vue';
import NewWorkflowDialog from '../components/NewWorkflowDialog.vue';
import SkillPicker from '../components/SkillPicker.vue';
import SkillReader from '../components/SkillReader.vue';
import Toggle from '../components/Toggle.vue';
import FlowCanvas from '../components/editor/FlowCanvas.vue';
import IssuesPanel from '../components/editor/IssuesPanel.vue';
import StepPanel from '../components/editor/StepPanel.vue';
import WorkflowPanel from '../components/editor/WorkflowPanel.vue';
import { api } from '../lib/api';
import { createEditor, provideEditor } from '../lib/editor';
import { downloadWorkflow } from '../lib/files';
import { addFixStep, clean, duplicateStep, indexOfId, insertStep, newRule, removeStep } from '../lib/model';
import { makeRoom } from '../lib/layout';
import { useAppState } from '../lib/state';
import { useTheme } from '../lib/theme';
import { toast } from '../lib/toast';
import type { InputValue } from '../lib/types';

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
watch(() => [props.name, route.query.new], () => {
  load();
  nextTick(() => flowCanvas.value?.center());
}, { immediate: true });

const flowCanvas = ref<InstanceType<typeof FlowCanvas>>();
async function applyTemplate() {
  const preset = editor.templateUpdate.value;
  if (preset && (await ask('Update from the template?', `The steps and retry loops are replaced with the latest "${preset.name}" template. Steps you added yourself are dropped. Nothing is saved until you click Save.`, { confirm: 'Update steps' }))) editor.applyTemplate(preset.id);
}

const selectedStep = computed(() => draft.value.steps.find((s) => s.id === selected.value) ?? null);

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
  makeRoom(draft.value, step.id);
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
  if (!current.value || !(await ask(`Delete ${current.value}?`, `The file .forge/workflows/${current.value}.json is removed. Runs already made with it stay.`, { confirm: 'Delete workflow', danger: true }))) return;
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
onBeforeRouteLeave((to) => !dirty.value || to.path === `/workflows/${fileName.value}` || ask('Leave without saving?', 'Your changes to this workflow are not saved and will be lost.', { confirm: 'Discard changes', danger: true }));
</script>

<template>
  <div class="editor">
    <header class="bar">
      <RouterLink to="/workflows" class="back" aria-label="Back to workflows"><ArrowLeft :size="18" /></RouterLink>
      <nav class="crumbs">
        <RouterLink to="/workflows">Workflows</RouterLink>
        <span>/</span>
        <button class="title" title="Rename and edit the workflow settings" @click="panel = 'settings'">{{ draft.name || fileName || 'untitled' }}<Pencil :size="13" /></button>
      </nav>
      <span v-if="errors.length" class="state bad"><TriangleAlert :size="14" />{{ errors.length }} issue{{ errors.length > 1 ? 's' : '' }}</span>
      <span v-else-if="dirty" class="state unsaved"><span class="dot" />{{ current ? 'Unsaved changes' : 'Not saved yet' }}</span>
      <span v-else class="state saved"><CircleCheck :size="14" />Saved</span>
      <span class="spacer" />
      <label class="default" :title="current ? 'Used when several workflows fit and you do not pass --workflow' : 'Save it first'">
        <Toggle :model-value="isDefault" :disabled="!current || isDefault" label="Default workflow" @update:model-value="makeDefault" />
        <span>Default</span>
      </label>
      <button class="btn primary save" :disabled="!dirty && canSave" @click="save">{{ !canSave && errors.length ? 'Fix issues to save' : dirty ? 'Save' : 'Saved' }}</button>
    </header>
    <div v-if="editor.templateUpdate.value" class="banner">
      <Info :size="16" />
      <span>The forge template <strong>{{ editor.templateUpdate.value.name }}</strong> has changed since this workflow was made from it.</span>
      <button class="btn sm" @click="applyTemplate"><RefreshCw :size="14" />Update from the template</button>
    </div>

    <div class="body">
      <nav class="rail">
        <button :class="{ on: panel === 'settings' }" @click="panel = panel === 'settings' ? null : 'settings'"><Settings2 :size="19" /><span>Settings</span></button>
        <button :class="{ on: panel === 'issues' }" @click="panel = panel === 'issues' ? null : 'issues'">
          <TriangleAlert :size="19" /><span>Issues</span><b v-if="errors.length" class="count">{{ errors.length }}</b>
        </button>
        <button @click="picking = { at: draft.steps.length }"><Plus :size="19" /><span>Add step</span></button>
        <button @click="showJson = true"><Code :size="19" /><span>JSON</span></button>
        <span class="spacer" />
        <button @click="toggleTheme"><Moon v-if="theme === 'light'" :size="19" /><Sun v-else :size="19" /><span>{{ theme === 'light' ? 'Dark' : 'Light' }}</span></button>
      </nav>

      <div v-if="missing" class="empty">
        <h2>No workflow named {{ name }}</h2>
        <RouterLink to="/workflows" class="btn">Back to workflows</RouterLink>
      </div>
      <FlowCanvas v-else ref="flowCanvas" @select="select" @pick="(t) => (picking = t)" @remove="remove" @duplicate="duplicate" @add-case="addCase" @background="closePanel" />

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
.bar { display: flex; align-items: center; gap: 12px; height: 56px; padding: 0 16px; border-bottom: 1px solid var(--border); background: var(--surface); }
.back { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 6px; color: var(--muted); }
.back:hover { background: var(--hover); color: var(--text); }
.crumbs { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14px; }
.crumbs a { color: var(--muted); }
.crumbs a:hover { color: var(--text); }
.crumbs > span { color: var(--border-strong); }
.title { display: flex; align-items: center; gap: 6px; border: 0; background: none; cursor: pointer; font-weight: 700; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.title svg { color: var(--muted); }
.title:hover svg { color: var(--primary); }
.state { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px; border-radius: 999px; font-size: 12.5px; font-weight: 600; }
.state.saved { background: var(--ok-soft); color: var(--ok); }
.state.unsaved { background: var(--warn-soft); color: var(--warn); }
.state.bad { background: var(--danger-soft); color: var(--danger); }
.state .dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.default { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); cursor: pointer; }
.save { min-width: 96px; font-weight: 600; }
.banner { display: flex; align-items: center; gap: 10px; padding: 8px 16px; border-bottom: 1px solid var(--border); background: var(--primary-soft); color: var(--text); font-size: 13px; }
.banner > svg { color: var(--primary); }
.banner .btn { margin-left: auto; }
.body { flex: 1; display: flex; min-height: 0; }
.rail { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 68px; padding: 10px 0; border-right: 1px solid var(--border); background: var(--surface); }
.rail button { position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px; width: 58px; padding: 7px 0 6px; border: 0; border-radius: 8px; background: none; cursor: pointer; color: var(--muted); }
.rail button span { font-size: 11px; font-weight: 500; }
.rail button:hover { background: var(--hover); color: var(--text); }
.rail button.on { background: var(--primary-soft); color: var(--primary); }
.count { position: absolute; top: 2px; right: 8px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--warn); color: #fff; font-size: 10.5px; display: grid; place-items: center; }
.empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 60px; text-align: center; }
.json { margin: 0; font-size: 12.5px; white-space: pre-wrap; }
</style>
