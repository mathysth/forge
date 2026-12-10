<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowRightLeft, BookOpen, Copy, Info, Minus, Plus, ShieldCheck, Sparkles, Star, Trash2, TriangleAlert, Wrench, X, Zap } from 'lucide-vue-next';
import ChoiceSelect from '../ChoiceSelect.vue';
import ModelPicker from './ModelPicker.vue';
import Segmented from '../Segmented.vue';
import SkillPicker from '../SkillPicker.vue';
import SkillReader from '../SkillReader.vue';
import Toggle from '../Toggle.vue';
import { api } from '../../lib/api';
import { useEditor } from '../../lib/editor';
import { resolveLayout, setPos } from '../../lib/layout';
import { favorites, toggleFavorite } from '../../lib/favorites';
import { addFixStep, argParts, argsExample, connect, errorsOf, indexOfId, kindOf, loopFixedBy, loopOfCheck, newRule, removePlaceholder, renameStep } from '../../lib/model';
import { toast } from '../../lib/toast';
import type { EffortValue, HostInfo, Step, StopValue, WhenValue } from '../../lib/types';

const props = defineProps<{ step: Step }>();
const emit = defineEmits<{ close: []; duplicate: []; remove: [] }>();
const editor = useEditor();
const { draft, changed, skills, placeholderList, otherWorkflows, folderOf } = editor;

type Tab = 'skill' | 'agent' | 'flow' | 'notes';
const tab = ref<Tab>('skill');
const picking = ref<'skill' | 'fix' | null>(null);
const reading = ref<string | null>(null);
const idText = ref(props.step.id);
watch(() => props.step.id, (id) => (idText.value = id));

const number = computed(() => indexOfId(draft.value, props.step.id) + 1);
const kind = computed(() => kindOf(draft.value, props.step));
const kindIcon = computed(() => ({ work: Zap, fresh: Sparkles, check: ShieldCheck, fix: Wrench })[kind.value]);
const stepErrors = computed(() => errorsOf(editor.errors.value, props.step.id));
const has = (pattern: RegExp) => stepErrors.value.some((e) => pattern.test(e));
const skill = computed(() => skills.value.find((s) => s.name === props.step.skill));

const idProblem = computed(() => {
  const v = idText.value.trim();
  if (!/^[a-z][a-z0-9-]*$/.test(v)) return 'Start with a letter; then lowercase letters, digits and hyphens only.';
  if (draft.value.steps.some((s) => s !== props.step && s.id === v)) return `Another step is already called ${v}.`;
  return '';
});
function onId() {
  if (idProblem.value) return;
  renameStep(draft.value, props.step, idText.value.trim());
  editor.selected.value = props.step.id;
  changed();
}

const tabIssue = computed(() => ({
  skill: has(/\.(id|skill)\b/) || !!idProblem.value || !props.step.skill || has(/args|placeholder|\{/),
  agent: has(/\.(context|agent|model|effort|map)\b/),
  flow: has(/\.(stop|when|verdict|outputs)\b|rules|switch|loop/),
  notes: false,
}));
const TABS: { id: Tab; label: string }[] = [
  { id: 'skill', label: 'Skill' },
  { id: 'agent', label: 'Agent' },
  { id: 'flow', label: 'Flow' },
  { id: 'notes', label: 'Notes' },
];

// ---- What the skill receives
const parts = computed(() => argParts(props.step.args));
const label = (key: string) => placeholderList.value.find((p) => p.key === key)?.label ?? key;
const addable = computed(() => placeholderList.value.filter((p) => p.key !== 'ticket_ref' && (p.key !== 'failed_reports' || !props.step.verdict)));
function addPlaceholder(key: string) {
  props.step.args = `${props.step.args ? `${props.step.args} ` : ''}{${key}}`;
  changed();
}
function dropPlaceholder(n: number) {
  props.step.args = removePlaceholder(props.step.args, n);
  changed();
}
const fixLoop = computed(() => loopFixedBy(draft.value, props.step.id));
const receivesFindings = computed(() => /\{failed_reports\}/.test(props.step.args || ''));

// ---- Execution
function set(field: Partial<Pick<Step, 'context' | 'stop' | 'when'>>) {
  Object.assign(props.step, field);
  changed();
}
function setVerdict(on: boolean) {
  props.step.verdict = on;
  if (!on) draft.value.loops.forEach((l) => (l.checks = l.checks.filter((c) => c !== props.step.id)));
  changed();
}
function setMap(on: boolean) {
  if (on) delete props.step.map;
  else props.step.map = false;
  changed();
}
const efforts = computed(() => editor.state.value?.enums.effort ?? []);
const providers = computed(() => editor.state.value?.models ?? []);
const EFFORT_TEXT: Record<string, string> = { low: 'Quick answers, little thinking', medium: 'Some thinking', high: 'Careful thinking', xhigh: 'Very careful thinking', max: 'Thinks as long as it needs' };
const effortChoices = computed(() => [
  { value: 'auto', label: 'Default', description: "The model's usual effort" },
  ...efforts.value.map((e) => ({ value: e, label: e === 'xhigh' ? 'Extra high' : e[0].toUpperCase() + e.slice(1), description: EFFORT_TEXT[e] ?? '' })),
]);
const agents = ref<HostInfo['agents']>([]);
api.host().then((h) => (agents.value = h.agents ?? [])).catch(() => undefined);
const customAgent = ref(false);
const agentChoices = computed(() => [
  { value: '', label: 'Automatic', description: props.step.verdict ? 'forge:evaluator: judges, never edits code' : 'A general agent that can read and edit code' },
  ...agents.value.map((a) => ({ value: a.name, label: a.name, description: a.description || a.origin })),
  { value: 'general-purpose', label: 'general-purpose', description: 'Claude Code built-in agent: reads, searches and edits' },
  { value: '__custom', label: 'Another agent…', description: 'Type the name of a subagent' },
]);
const agentValue = computed(() => (customAgent.value || (props.step.agent && !agentChoices.value.some((c) => c.value === props.step.agent)) ? '__custom' : props.step.agent || ''));
function setAgent(value: string) {
  customAgent.value = value === '__custom';
  if (!customAgent.value) props.step.agent = value || undefined;
  changed();
}
const place = computed(() => resolveLayout(draft.value)[props.step.id] ?? { x: 0, y: 0, z: 1 });
function setPlace(axis: 'x' | 'y' | 'z', value: string) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return;
  setPos(draft.value, props.step.id, { [axis]: axis === 'z' ? n : Math.max(0, n) });
  changed();
}
const readingAgent = ref<string | null>(null);
// The agent file behind the choice, when there is one: Automatic means forge:evaluator for a check.
const readableAgent = computed(() => {
  const name = props.step.agent || (props.step.verdict ? 'forge:evaluator' : '');
  return agents.value.some((a) => a.name === name) ? name : null;
});
const leavesSession = computed(() => (props.step.context || 'main') === 'main' && !!(props.step.model || props.step.effort));
function setModel(value: string) {
  if (value) props.step.model = value;
  else delete props.step.model;
  changed();
}
function setEffort(value: EffortValue | 'auto') {
  if (value === 'auto') delete props.step.effort;
  else props.step.effort = value;
  changed();
}
const outputsText = computed({
  get: () => (props.step.outputs || []).join(', '),
  set: (v: string) => {
    props.step.outputs = v.split(',').map((x) => x.trim()).filter(Boolean);
    changed();
  },
});

// ---- Retry loop
const checkLoop = computed(() => loopOfCheck(draft.value, props.step.id));
const laterSteps = computed(() => draft.value.steps.slice(number.value).filter((s) => !s.verdict));
const earlierChecks = computed(() => draft.value.steps.slice(0, number.value - 1).filter((s) => s.verdict));
function setFix(value: string) {
  if (value === '__new') {
    picking.value = 'fix';
    return;
  }
  connect(draft.value, props.step.id, value);
  changed();
}
function onFixSkill(name: string) {
  picking.value = null;
  const fix = addFixStep(draft.value, props.step.id, name);
  changed();
  toast(`If ${props.step.id} fails, ${fix.id} gets its report, fixes, then ${props.step.id} runs again`);
}
function toggleFixOf(checkId: string) {
  const on = draft.value.loops.some((l) => l.fix === props.step.id && l.checks.includes(checkId));
  connect(draft.value, checkId, on ? '' : props.step.id);
  changed();
}
function bump(loop: { max: number }, by: number) {
  loop.max = Math.min(5, Math.max(1, Number(loop.max) + by));
  changed();
}

// ---- Special cases
function addCase() {
  props.step.rules = [...(props.step.rules || []), newRule(otherWorkflows.value)];
  tab.value = 'flow';
  changed();
}
function setThen(index: number, value: string) {
  const rule = props.step.rules![index];
  if (value === 'stop') {
    rule.then = 'stop';
    delete rule.workflow;
    delete rule.ask;
  } else {
    rule.then = 'switch';
    rule.workflow = value.slice(7);
    if (rule.ask === undefined) rule.ask = true;
  }
  changed();
}
function removeCase(index: number) {
  props.step.rules!.splice(index, 1);
  changed();
}

function onSkill(name: string) {
  picking.value = null;
  props.step.skill = name;
  changed();
}
async function copyPath(path: string) {
  await navigator.clipboard.writeText(path);
  toast('Path copied');
}
defineExpose({ addCase });
</script>

<template>
  <aside class="panel">
    <header>
      <span class="tile" :class="kind"><component :is="kindIcon" :size="18" /></span>
      <div class="titles">
        <span class="over">Step {{ number }}</span>
        <h2>{{ step.id }}</h2>
      </div>
      <button class="btn ghost icon sm" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
    </header>
    <nav class="tabs">
      <button v-for="t in TABS" :key="t.id" :class="{ on: tab === t.id }" @click="tab = t.id">
        {{ t.label }}<span v-if="tabIssue[t.id]" class="dot" />
        <span v-if="t.id === 'agent' && (step.model || step.effort)" class="count">{{ [step.model, step.effort].filter(Boolean).length }}</span>
        <span v-if="t.id === 'flow' && step.rules?.length" class="count">{{ step.rules.length }}</span>
      </button>
    </nav>

    <div class="scroll">
      <p v-if="stepErrors.length" class="issues"><TriangleAlert :size="16" />{{ stepErrors.join(' · ') }}</p>

      <div v-if="tab === 'skill'" class="pane">
        <div class="skill-box">
          <div class="skill-head">
            <code>{{ step.skill || 'No skill yet' }}</code>
            <button class="btn sm" @click="picking = 'skill'"><ArrowRightLeft :size="14" />{{ step.skill ? 'Change' : 'Choose' }}</button>
          </div>
          <p v-if="!step.skill" class="hint">Pick the skill this step runs.</p>
          <p v-else-if="!skill" class="hint">Not installed on this machine. The step is kept; install the skill before running the workflow.</p>
          <template v-else>
            <p class="desc">{{ skill.description || 'No description' }}</p>
            <div class="row">
              <button class="btn ghost sm" @click="reading = skill.name"><BookOpen :size="15" />Read it</button>
              <button class="btn ghost sm" :class="{ fav: favorites.has(skill.name) }" @click="toggleFavorite(skill.name)"><Star :size="15" />{{ favorites.has(skill.name) ? 'Favorite' : 'Favorite' }}</button>
              <button v-if="skill.path" class="btn ghost sm" title="Copy the path to edit this skill" @click="copyPath(skill.path)"><Copy :size="15" />Path</button>
            </div>
          </template>
        </div>

        <div class="field">
          <label for="step-id">Step name</label>
          <input id="step-id" v-model="idText" class="input mono" :class="{ bad: idProblem }" @input="onId" @blur="idText = step.id" />
          <span class="hint" :class="{ error: idProblem }">{{ idProblem || 'Shown on the card and in reports. Unique in this workflow.' }}</span>
        </div>

        <h3>What the skill receives</h3>
        <p class="hint">The text after the skill name, as if you typed <code>/{{ step.skill || 'skill' }} …</code> yourself. forge fills in each value at every run.</p>
        <div v-if="fixLoop || receivesFindings" class="note" :class="receivesFindings ? 'ok' : 'warn'">
          <Info :size="16" />
          <div v-if="receivesFindings">This step receives the report of each check that failed ({{ fixLoop?.checks.join(', ') || 'a check' }}).</div>
          <div v-else>
            This step does not receive what {{ fixLoop?.checks.join(' or ') }} found yet.
            <button class="btn sm" @click="addPlaceholder('failed_reports')"><Plus :size="14" />Give it what the checks found</button>
          </div>
        </div>
        <div class="args">
          <template v-for="(part, i) in parts" :key="i">
            <span v-if="'key' in part" class="pill" :title="placeholderList.find((p) => p.key === part.key)?.help">
              {{ label(part.key) }}<button aria-label="Remove" @click="dropPlaceholder(part.index)">×</button>
            </span>
            <code v-else>{{ part.text }}</code>
          </template>
          <span v-if="!parts.length" class="muted">Nothing: the skill runs with no text after its name.</span>
        </div>
        <div class="preview mono">/{{ step.skill || 'skill' }} {{ argsExample(step.args, placeholderList) }}</div>
        <span class="label add">Add a value</span>
        <div class="placeholders">
          <button v-for="p in addable" :key="p.key" class="ph" :title="p.help" @click="addPlaceholder(p.key)"><Plus :size="13" />{{ p.label }}</button>
        </div>
        <details class="raw">
          <summary>Edit as text</summary>
          <input v-model="step.args" class="input mono" placeholder="nothing" @input="changed" />
        </details>
      </div>

      <div v-else-if="tab === 'agent'" class="pane">
        <div class="field">
          <span class="label">Who runs it</span>
          <div class="cards">
            <button class="opt" :class="{ on: (step.context || 'main') === 'main' && !leavesSession }" @click="set({ context: 'main' })">
              <Zap :size="16" /><strong>This session</strong><span>Your Claude session, which remembers what was done so far. Best for doing the work.</span>
            </button>
            <button class="opt" :class="{ on: step.context === 'fresh' || leavesSession }" @click="set({ context: 'fresh' })">
              <Sparkles :size="16" /><strong>A fresh agent</strong><span>Starts clean: only the ticket, the files and the reports. Judges more honestly. Best for checks.</span>
            </button>
          </div>
        </div>
        <div class="field">
          <span class="label">Model</span>
          <ModelPicker :model-value="step.model || ''" :providers="providers" @update:model-value="setModel" />
        </div>
        <div class="field">
          <span class="label">Thinking effort</span>
          <ChoiceSelect :model-value="step.effort || 'auto'" :choices="effortChoices" name="Thinking effort" @update:model-value="(v) => setEffort(v as EffortValue | 'auto')" />
        </div>
        <p class="hint">Leave both on default unless a step needs it: more effort to plan, fix and check, a faster model to fetch a ticket.</p>
        <p v-if="leavesSession" class="note warn"><TriangleAlert :size="16" /><span>With a model or an effort, this step runs in a fresh agent instead of your session: it gets the run folder (ticket, plan, progress), not the conversation.</span></p>
        <div v-if="step.context === 'fresh' || leavesSession" class="field">
          <span class="label">Which agent</span>
          <ChoiceSelect :model-value="agentValue" :choices="agentChoices" name="Which agent" @update:model-value="setAgent" />
          <button v-if="readableAgent" class="btn ghost sm read-agent" @click="readingAgent = readableAgent"><BookOpen :size="15" />Read {{ readableAgent }}</button>
          <p v-else-if="step.agent === 'general-purpose'" class="note ok"><Info :size="16" /><span>Built into Claude Code, so there is no file to read: a general agent that can read, search and edit code with all the tools of your session.</span></p>
          <input v-if="agentValue === '__custom'" v-model="step.agent" class="input mono" placeholder="e.g. my-plugin:reviewer" @input="changed" />
          <span class="hint">The subagents installed in Claude Code (yours, the project's and your plugins') are listed here.</span>
        </div>
        <div class="field switch">
          <div>
            <span class="label">Code map (Graphify)</span>
            <p class="hint">forge adds an instruction to the skill: query the Graphify map before opening files, whatever the skill. Before the step, the map is updated only if the code changed since the last update. Turn it off when the step does not read code.</p>
          </div>
          <Toggle :model-value="step.map !== false" label="Code map (Graphify)" @update:model-value="setMap" />
        </div>
      </div>

      <div v-else-if="tab === 'flow'" class="pane">
        <div class="field switch">
          <div>
            <span class="label">This step checks the work</span>
            <p class="hint">It answers pass, fail or blocked and writes a short report. Only a check can start a retry loop.</p>
          </div>
          <Toggle :model-value="!!step.verdict" label="This step checks the work" @update:model-value="setVerdict" />
        </div>

        <template v-if="step.verdict">
          <h3>If this check fails</h3>
          <div class="field">
            <select id="step-fix" class="select" :value="checkLoop?.fix ?? ''" @change="setFix(($event.target as HTMLSelectElement).value)">
              <option value="">Nothing, just report it</option>
              <optgroup v-if="laterSteps.length" label="A step already in this workflow">
                <option v-for="s in laterSteps" :key="s.id" :value="s.id">Run {{ s.id }} ({{ s.skill }})</option>
              </optgroup>
              <option value="__new">Run a new step…</option>
            </select>
            <span class="hint">{{ checkLoop ? `${checkLoop.fix} runs with what this check found, then this check runs again.` : 'Pick the step that fixes what this check finds, e.g. forge:fix.' }}</span>
          </div>
          <div v-if="checkLoop" class="field inline">
            <span class="label">Retry at most</span>
            <div class="stepper"><button aria-label="Fewer" @click="bump(checkLoop, -1)"><Minus :size="14" /></button><span>{{ checkLoop.max }}×</span><button aria-label="More" @click="bump(checkLoop, 1)"><Plus :size="14" /></button></div>
          </div>
        </template>
        <template v-else-if="earlierChecks.length">
          <h3>Fixes the failures of</h3>
          <div class="chips">
            <button v-for="c in earlierChecks" :key="c.id" class="chip" :class="{ on: fixLoop?.checks.includes(c.id) }" @click="toggleFixOf(c.id)">{{ c.id }}</button>
          </div>
          <span class="hint">{{ fixLoop ? 'When one of them fails, this step runs, then they run again. Otherwise it is skipped.' : 'Pick the checks this step repairs. Without one, it runs once like any step.' }}</span>
          <div v-if="fixLoop" class="field inline">
            <span class="label">Retry at most</span>
            <div class="stepper"><button aria-label="Fewer" @click="bump(fixLoop, -1)"><Minus :size="14" /></button><span>{{ fixLoop.max }}×</span><button aria-label="More" @click="bump(fixLoop, 1)"><Plus :size="14" /></button></div>
          </div>
        </template>

        <h3>After this step</h3>
        <div class="field">
          <Segmented :model-value="step.stop || 'never'" :options="[{ value: 'never', label: 'Go on' }, { value: 'if-questions', label: 'Wait if it has questions' }, { value: 'always', label: 'Always wait for me' }]" @update:model-value="(v) => set({ stop: v as StopValue })" />
          <span class="hint">{{ step.stop === 'always' ? 'forge always waits for you here (good at the end, before committing).'
            : step.stop === 'if-questions' ? 'forge waits only if the step needs a decision from you.' : 'forge goes straight to the next step.' }}</span>
        </div>

        <h3>Special cases</h3>
        <p class="hint">When this step is done, the agent looks at what it found. If one of these situations is true, forge does what you chose instead of going on, and tells you why.</p>
        <div v-for="(rule, i) in step.rules || []" :key="i" class="case">
          <div class="case-head"><span>If</span><button class="btn ghost icon sm danger" title="Remove this case" @click="removeCase(i)"><Trash2 :size="15" /></button></div>
          <textarea v-model="rule.if" class="textarea" placeholder="Describe the situation, e.g. the ticket only touches the backend" @input="changed" />
          <span class="case-then">Then</span>
          <select class="select" :value="rule.then === 'switch' ? `switch:${rule.workflow}` : 'stop'" @change="setThen(i, ($event.target as HTMLSelectElement).value)">
            <option v-for="n in otherWorkflows" :key="n" :value="`switch:${n}`">Switch to the workflow {{ n }}{{ folderOf(n) ? ` (in ${folderOf(n)})` : '' }}</option>
            <option v-if="rule.then === 'switch' && rule.workflow && !otherWorkflows.includes(rule.workflow)" :value="`switch:${rule.workflow}`">Switch to {{ rule.workflow }} (missing)</option>
            <option value="stop">Stop and tell me</option>
          </select>
          <template v-if="rule.then === 'switch'">
            <Segmented :model-value="rule.ask === false ? 'own' : 'ask'" :options="[{ value: 'ask', label: 'Ask me first' }, { value: 'own', label: 'Switch on its own' }]"
              @update:model-value="(v) => ((rule.ask = v === 'ask'), changed())" />
          </template>
        </div>
        <button class="btn sm" @click="addCase"><Plus :size="14" />Add a special case</button>
        <p v-if="!otherWorkflows.length" class="hint">To switch to another workflow, create it first.</p>

        <h3>Place on the map</h3>
        <div class="xyz">
          <label v-for="axis in (['x', 'y', 'z'] as const)" :key="axis" class="field">
            <span class="label">{{ axis === 'z' ? 'Z (layer)' : axis.toUpperCase() }}</span>
            <input class="input mono" type="number" :step="axis === 'z' ? 1 : 20" :value="place[axis]" @change="setPlace(axis, ($event.target as HTMLInputElement).value)" />
          </label>
        </div>
        <span class="hint">X and Y in pixels from the top left of the map. A higher Z puts the card in front of the ones it overlaps. Where a card sits never changes the order: the arrows do.</span>

        <h3>More</h3>
        <div class="field">
          <span class="label">When to run it</span>
          <Segmented :model-value="step.when || 'always'" :options="[{ value: 'always', label: 'Always' }, { value: 'runtime', label: 'Only if the app runs' }]" @update:model-value="(v) => set({ when: v as WhenValue })" />
          <span class="hint">{{ step.when === 'runtime' ? 'Skipped in projects without an app to test. For browser or API tests.' : 'Runs in every project.' }}</span>
        </div>
        <div class="field">
          <label for="step-outputs">Files this step must create</label>
          <input id="step-outputs" v-model.lazy="outputsText" class="input mono" placeholder="e.g. plan.md" />
          <span class="hint">Comma-separated. forge refuses to mark the step done while one is missing.</span>
        </div>
      </div>

      <div v-else class="pane">
        <div class="field">
          <label for="step-notes">Notes for the agent</label>
          <textarea id="step-notes" v-model="step.notes" class="textarea tall" placeholder="e.g. Ignore wording differences in labels. The comments of the ticket matter as much as its description." @input="changed" />
          <span class="hint">Given to the agent with the skill, every time this step runs.{{ draft.notes.trim() ? ' The notes of the whole workflow are added too.' : '' }}</span>
        </div>
      </div>
    </div>

    <footer>
      <button class="btn ghost sm" @click="emit('duplicate')"><Copy :size="15" />Duplicate</button>
      <button class="btn ghost sm danger" @click="emit('remove')"><Trash2 :size="15" />Delete</button>
      <span class="spacer" />
      <button class="btn primary" @click="emit('close')">Done</button>
    </footer>

    <SkillPicker v-if="picking" :skills="skills" :title="picking === 'fix' ? `If ${step.id} fails, run…` : 'Which skill does this step run?'"
      :prefer="picking === 'fix' ? /fix|retours|feedback|address|correct/ : undefined" @pick="(n) => (picking === 'fix' ? onFixSkill(n) : onSkill(n))" @read="(n) => (reading = n)" @close="picking = null" />
    <SkillReader v-if="reading" :name="reading" @close="reading = null" />
    <SkillReader v-if="readingAgent" :name="readingAgent" kind="agent" @close="readingAgent = null" />
  </aside>
</template>

<style scoped>
.panel { display: flex; flex-direction: column; width: 460px; flex: none; border-left: 1px solid var(--border); background: var(--surface); min-height: 0; }
header { display: flex; align-items: center; gap: 12px; padding: 16px 18px 12px; }
.titles { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.over { font-size: 12px; font-weight: 600; color: var(--muted); }
header h2 { font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tile { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; background: #fff0e8; color: var(--brand); }
.tile.fresh { background: var(--primary-soft); color: var(--primary); } .tile.check { background: var(--ok-soft); color: var(--ok); } .tile.fix { background: var(--warn-soft); color: var(--warn); }
.tabs { display: flex; gap: 4px; padding: 0 14px; border-bottom: 1px solid var(--border); }
.tabs button { position: relative; display: flex; align-items: center; gap: 6px; padding: 10px 8px; border: 0; border-bottom: 2px solid transparent; background: none; cursor: pointer; font-weight: 500; color: var(--muted); }
.tabs button:hover { color: var(--text); }
.tabs button.on { color: var(--text); border-bottom-color: var(--primary); font-weight: 600; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--warn); }
.count { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--primary-soft); color: var(--primary); font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.scroll { flex: 1; overflow: auto; }
.pane { padding: 18px; }
h3 { font-size: 13.5px; font-weight: 700; margin: 22px 0 6px; }
.issues { display: flex; gap: 8px; margin: 0; padding: 10px 18px; background: var(--warn-soft); color: var(--warn); font-size: 13px; }
.skill-box { padding: 12px 14px; margin-bottom: 18px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); }
.skill-head { display: flex; align-items: center; gap: 8px; }
.skill-head code { flex: 1; font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.desc { margin: 8px 0; font-size: 13px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.row { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; margin-left: -8px; }
.fav { color: #c98a00; }
.note { display: flex; gap: 8px; padding: 10px 12px; margin: 8px 0 12px; border-radius: 6px; font-size: 13px; }
.note.ok { background: var(--ok-soft); color: var(--ok); }
.note.warn { background: var(--warn-soft); color: var(--warn); }
.note > svg { flex: none; margin-top: 1px; }
.note .btn { margin-top: 8px; }
.args { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 40px; padding: 8px; margin-top: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-2); }
.pill { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 4px; background: var(--primary-soft); color: var(--primary); font-weight: 600; font-size: 12.5px; }
.pill button { border: 0; background: none; color: inherit; cursor: pointer; padding: 0 2px; font-size: 15px; }
.preview { margin-top: 8px; padding: 8px 10px; border-radius: 6px; background: var(--bar); color: #f6f1ec; overflow-x: auto; white-space: nowrap; }
.add { display: block; margin: 14px 0 6px; }
.placeholders { display: flex; flex-wrap: wrap; gap: 6px; }
.ph { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 9px; border: 1px dashed var(--border-strong); border-radius: 999px; background: var(--surface); cursor: pointer; font-size: 12.5px; }
.ph:hover { border-color: var(--primary); color: var(--primary); }
.raw { margin-top: 14px; font-size: 13px; }
.raw summary { cursor: pointer; color: var(--muted); margin-bottom: 6px; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.opt { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 10px 12px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); cursor: pointer; text-align: left; }
.opt span { font-size: 12px; color: var(--muted); }
.opt > svg { color: var(--muted); }
.opt:hover { border-color: var(--primary); }
.opt.on { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); background: var(--primary-soft); }
.opt.on > svg { color: var(--primary); }
.read-agent { align-self: flex-start; margin: 4px 0 0 -8px; }
.xyz { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.xyz .field { margin-bottom: 4px; }
.pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
.pair .field { margin-bottom: 6px; }
.switch { flex-direction: row; align-items: flex-start; justify-content: space-between; gap: 12px; }
.switch p { margin: 4px 0 0; }
.inline { flex-direction: row; align-items: center; justify-content: space-between; margin-top: 8px; }
.stepper { display: inline-flex; align-items: center; border: 1px solid var(--border-strong); border-radius: 6px; overflow: hidden; }
.stepper button { display: grid; place-items: center; width: 30px; height: 30px; border: 0; background: var(--surface); cursor: pointer; }
.stepper span { min-width: 40px; text-align: center; font-weight: 600; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.chip { height: 28px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); cursor: pointer; font-family: ui-monospace, monospace; font-size: 12.5px; }
.chip.on { border-color: var(--primary); background: var(--primary-soft); color: var(--primary); font-weight: 600; }
.case { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px 12px; margin-bottom: 10px; border: 1px solid var(--warn); border-left-width: 3px; border-radius: 6px; background: var(--warn-soft); }
.case-head { display: flex; align-items: center; justify-content: space-between; }
.case-head span, .case-then { font-size: 11.5px; font-weight: 700; text-transform: uppercase; color: var(--warn); }
.tall { min-height: 160px; }
footer { display: flex; align-items: center; gap: 4px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
