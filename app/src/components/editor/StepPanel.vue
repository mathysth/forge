<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { BookOpen, Copy, Info, Minus, Plus, Search, ShieldCheck, Sparkles, Star, Trash2, TriangleAlert, Wrench, X, Zap } from 'lucide-vue-next';
import Section from './Section.vue';
import Segmented from '../Segmented.vue';
import SkillPicker from '../SkillPicker.vue';
import SkillReader from '../SkillReader.vue';
import Toggle from '../Toggle.vue';
import { useEditor } from '../../lib/editor';
import { favorites, toggleFavorite } from '../../lib/favorites';
import { addFixStep, argParts, argsExample, connect, errorsOf, indexOfId, kindOf, loopFixedBy, loopOfCheck, newRule, removePlaceholder, renameStep } from '../../lib/model';
import { toast } from '../../lib/toast';
import type { ContextValue, EffortValue, Step, StopValue, WhenValue } from '../../lib/types';

const props = defineProps<{ step: Step }>();
const emit = defineEmits<{ close: []; duplicate: []; remove: [] }>();
const editor = useEditor();
const { draft, changed, skills, placeholderList, otherWorkflows, folderOf } = editor;

const open = reactive<Record<string, boolean>>({ skill: true, inputs: false, execution: false, loop: false, cases: false, notes: false });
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

const status = computed(() => ({
  skill: has(/\.(id|skill)\b/) || idProblem.value || !props.step.skill ? 'issue' : 'ok',
  inputs: has(/args|placeholder|\{/) ? 'issue' : 'ok',
  execution: has(/\.(context|stop|when|verdict|outputs|agent|model|effort)\b/) ? 'issue' : 'ok',
  cases: has(/rules|switch/) ? 'issue' : props.step.rules?.length ? 'ok' : null,
}) as const);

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
const models = computed(() => editor.state.value?.enums.model ?? []);
const efforts = computed(() => editor.state.value?.enums.effort ?? []);
const customModel = computed(() => !!props.step.model && !models.value.includes(props.step.model));
const leavesSession = computed(() => (props.step.context || 'main') === 'main' && !!(props.step.model || props.step.effort));
function setModel(value: string) {
  if (value === '__custom') props.step.model = props.step.model && customModel.value ? props.step.model : 'claude-';
  else if (value) props.step.model = value;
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
  open.cases = true;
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
      <h2>{{ number }}. {{ step.id }}</h2>
      <button class="btn ghost icon sm" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
    </header>

    <div class="scroll">
      <p v-if="stepErrors.length" class="issues"><TriangleAlert :size="16" />{{ stepErrors.join(' · ') }}</p>

      <Section title="Skill" :open="open.skill" :status="status.skill" @toggle="open.skill = !open.skill">
        <div class="field">
          <label for="step-id">Step name</label>
          <input id="step-id" v-model="idText" class="input mono" :class="{ bad: idProblem }" @input="onId" @blur="idText = step.id" />
          <span class="hint" :class="{ error: idProblem }">{{ idProblem || 'Shown on the card and in reports. Unique in this workflow.' }}</span>
        </div>
        <div class="field">
          <span class="label">Skill it runs</span>
          <button class="pick" @click="picking = 'skill'"><Search :size="16" /><code>{{ step.skill || 'Choose a skill…' }}</code><span class="muted">Change</span></button>
          <span v-if="!step.skill" class="hint">Pick the skill this step runs.</span>
          <span v-else-if="!skill" class="hint">Not installed on this machine. The step is kept; install the skill before running the workflow.</span>
          <template v-else>
            <span class="hint">{{ skill.description || 'No description' }}</span>
            <div class="row">
              <button class="btn sm" @click="reading = skill.name"><BookOpen :size="15" />Read the skill</button>
              <button class="btn ghost sm" :class="{ fav: favorites.has(skill.name) }" @click="toggleFavorite(skill.name)"><Star :size="15" />{{ favorites.has(skill.name) ? 'Favorite' : 'Add to favorites' }}</button>
              <button v-if="skill.path" class="btn ghost icon sm" title="Copy the path to edit this skill" @click="copyPath(skill.path)"><Copy :size="15" /></button>
            </div>
          </template>
        </div>
      </Section>

      <Section title="What the skill receives" :open="open.inputs" :status="status.inputs" @toggle="open.inputs = !open.inputs">
        <p class="hint">The text after the skill name, as if you typed <code>/{{ step.skill || 'skill' }} …</code> yourself. forge fills in each value at every run.</p>
        <div v-if="fixLoop || receivesFindings" class="note" :class="receivesFindings ? 'ok' : 'warn'">
          <Info :size="16" />
          <div v-if="receivesFindings">This step receives the report of each check that failed ({{ fixLoop?.checks.join(', ') || 'a check' }}): forge passes their paths; the skill opens them and fixes what they list.</div>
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
        <details class="raw">
          <summary>Edit as text</summary>
          <input v-model="step.args" class="input mono" placeholder="nothing" @input="changed" />
        </details>
        <span class="label add">Add a value</span>
        <div class="placeholders">
          <button v-for="p in addable" :key="p.key" class="ph" @click="addPlaceholder(p.key)">
            <span class="ph-top"><span class="pill">{{ p.label }}</span><Plus :size="15" /></span>
            <span class="hint">{{ p.help }}</span>
          </button>
        </div>
        <div class="preview mono">/{{ step.skill || 'skill' }} {{ argsExample(step.args, placeholderList) }}</div>
      </Section>

      <Section title="How it runs" :open="open.execution" :status="status.execution" @toggle="open.execution = !open.execution">
        <div class="field">
          <span class="label">Who runs it</span>
          <Segmented :model-value="step.context || 'main'" :options="[{ value: 'main', label: 'This session' }, { value: 'fresh', label: 'Fresh agent' }]" @update:model-value="(v) => set({ context: v as ContextValue })" />
          <span class="hint">{{ step.context === 'fresh'
            ? 'A new agent that never saw how the code was written: it only gets the ticket, the files and the reports. It judges more honestly. Best for checks.'
            : 'The agent of your Claude session, which remembers everything done so far. Best for doing the work: coding, fixing.' }}</span>
        </div>
        <div class="field">
          <label for="step-model">Model</label>
          <select id="step-model" class="select" :value="customModel ? '__custom' : step.model || ''" @change="setModel(($event.target as HTMLSelectElement).value)">
            <option value="">Auto (the session's model)</option>
            <option v-for="m in models" :key="m" :value="m">{{ m[0].toUpperCase() + m.slice(1) }}</option>
            <option value="__custom">Another model id…</option>
          </select>
          <input v-if="customModel" v-model="step.model" class="input mono" placeholder="claude-…" @input="changed" />
        </div>
        <div class="field">
          <span class="label">Reasoning effort</span>
          <Segmented :model-value="step.effort || 'auto'" :options="[{ value: 'auto', label: 'Auto' }, ...efforts.map((e) => ({ value: e, label: e }))]"
            @update:model-value="(v) => setEffort(v as EffortValue | 'auto')" />
          <span class="hint">Auto keeps the defaults. As a starting point: more effort to plan, fix and check; less to fetch a ticket.</span>
          <span v-if="leavesSession" class="hint warn"><TriangleAlert :size="14" />With a model or an effort, this step runs in a fresh agent instead of your session: it gets the run folder (ticket, plan, progress), not the conversation.</span>
        </div>
        <div v-if="step.context === 'fresh' || leavesSession" class="field">
          <label for="step-agent">Kind of agent</label>
          <input id="step-agent" v-model="step.agent" class="input mono" placeholder="automatic" @input="changed" />
          <span class="hint">Empty: {{ step.verdict ? 'forge:evaluator, which only judges and never edits code' : 'a general agent' }}. Fill it to use a subagent you installed in Claude Code.</span>
        </div>
        <div class="field switch">
          <div>
            <span class="label">This step checks the work</span>
            <p class="hint">It answers pass, fail or blocked and writes a short report. Only a check can start a retry loop.</p>
          </div>
          <Toggle :model-value="!!step.verdict" label="This step checks the work" @update:model-value="setVerdict" />
        </div>
        <div class="field">
          <span class="label">Stop after this step?</span>
          <Segmented :model-value="step.stop || 'never'" :options="[{ value: 'never', label: 'Never' }, { value: 'if-questions', label: 'If questions' }, { value: 'always', label: 'Always' }]" @update:model-value="(v) => set({ stop: v as StopValue })" />
          <span class="hint">{{ step.stop === 'always' ? 'forge always waits for you here (good at the end, before committing).'
            : step.stop === 'if-questions' ? 'forge waits only if the step needs a decision from you.' : 'forge goes straight to the next step.' }}</span>
        </div>
        <div class="field">
          <span class="label">When to run it</span>
          <Segmented :model-value="step.when || 'always'" :options="[{ value: 'always', label: 'Always' }, { value: 'runtime', label: 'Only if the app runs' }]" @update:model-value="(v) => set({ when: v as WhenValue })" />
          <span class="hint">{{ step.when === 'runtime' ? 'Skipped in projects without an app to test. For browser or API tests.' : 'Runs in every project.' }}</span>
        </div>
        <div class="field">
          <label for="step-outputs">Files this step must create</label>
          <input id="step-outputs" v-model.lazy="outputsText" class="input mono" placeholder="e.g. plan.md" />
          <span class="hint">Comma-separated. forge refuses to mark the step done while one is missing. Empty: no file is required.</span>
        </div>
      </Section>

      <Section v-if="step.verdict" title="If this check fails" :open="open.loop" :status="checkLoop ? 'ok' : null" @toggle="open.loop = !open.loop">
        <div class="field">
          <label for="step-fix">Then run</label>
          <select id="step-fix" class="select" :value="checkLoop?.fix ?? ''" @change="setFix(($event.target as HTMLSelectElement).value)">
            <option value="">Nothing, just report it</option>
            <optgroup v-if="laterSteps.length" label="A step already in this workflow">
              <option v-for="s in laterSteps" :key="s.id" :value="s.id">{{ s.id }} ({{ s.skill }})</option>
            </optgroup>
            <option value="__new">A new step running…</option>
          </select>
          <span class="hint">{{ checkLoop ? `When this check fails, ${checkLoop.fix} runs with what it found, then this check runs again.` : 'Pick the step that fixes what this check finds, e.g. forge:fix.' }}</span>
        </div>
        <div v-if="checkLoop" class="field">
          <span class="label">Retry at most</span>
          <div class="stepper"><button aria-label="Fewer" @click="bump(checkLoop, -1)"><Minus :size="14" /></button><span>{{ checkLoop.max }}×</span><button aria-label="More" @click="bump(checkLoop, 1)"><Plus :size="14" /></button></div>
          <span class="hint">After that, forge stops retrying and reports what still fails.</span>
        </div>
      </Section>
      <Section v-else-if="earlierChecks.length" title="Retry loop" :open="open.loop" :status="fixLoop ? 'ok' : null" @toggle="open.loop = !open.loop">
        <div class="field">
          <span class="label">Fixes the failures of</span>
          <div class="chips">
            <button v-for="c in earlierChecks" :key="c.id" class="chip" :class="{ on: fixLoop?.checks.includes(c.id) }" @click="toggleFixOf(c.id)">{{ c.id }}</button>
          </div>
          <span class="hint">{{ fixLoop ? 'When one of them fails, this step runs, then they run again. Otherwise it is skipped.' : 'Pick the checks this step repairs. Without one, it runs once like any step.' }}</span>
        </div>
        <div v-if="fixLoop" class="field">
          <span class="label">Retry at most</span>
          <div class="stepper"><button aria-label="Fewer" @click="bump(fixLoop, -1)"><Minus :size="14" /></button><span>{{ fixLoop.max }}×</span><button aria-label="More" @click="bump(fixLoop, 1)"><Plus :size="14" /></button></div>
        </div>
      </Section>

      <Section title="Special cases" :open="open.cases" :status="status.cases" @toggle="open.cases = !open.cases">
        <p class="hint">When this step is done, the agent looks at what it found. If one of these situations is true, forge does what you chose instead of going on, and tells you why.</p>
        <div v-for="(rule, i) in step.rules || []" :key="i" class="case">
          <label class="label">If</label>
          <textarea v-model="rule.if" class="textarea" placeholder="Describe the situation, e.g. the ticket only touches the backend" @input="changed" />
          <label class="label">Then</label>
          <div class="row">
            <select class="select" :value="rule.then === 'switch' ? `switch:${rule.workflow}` : 'stop'" @change="setThen(i, ($event.target as HTMLSelectElement).value)">
              <option v-for="n in otherWorkflows" :key="n" :value="`switch:${n}`">Switch to the workflow {{ n }}{{ folderOf(n) ? ` (in ${folderOf(n)})` : '' }}</option>
              <option v-if="rule.then === 'switch' && rule.workflow && !otherWorkflows.includes(rule.workflow)" :value="`switch:${rule.workflow}`">Switch to {{ rule.workflow }} (missing)</option>
              <option value="stop">Stop and tell me</option>
            </select>
            <button class="btn ghost icon danger" title="Remove this case" @click="removeCase(i)"><Trash2 :size="16" /></button>
          </div>
          <template v-if="rule.then === 'switch'">
            <Segmented :model-value="rule.ask === false ? 'own' : 'ask'" :options="[{ value: 'ask', label: 'Ask me first' }, { value: 'own', label: 'Switch on its own' }]"
              @update:model-value="(v) => ((rule.ask = v === 'ask'), changed())" />
            <span class="hint">{{ rule.ask !== false ? 'forge pauses and asks you. If you say no, it goes on with this workflow.' : 'forge starts the other workflow right away and tells you.' }}</span>
          </template>
          <span v-else class="hint">forge pauses here and tells you what it saw. It goes on when you say so.</span>
        </div>
        <button class="btn sm" @click="addCase"><Plus :size="14" />Add a special case</button>
        <p v-if="!otherWorkflows.length" class="hint">To switch to another workflow, create it first.</p>
      </Section>

      <Section title="Notes for the agent" :open="open.notes" :status="step.notes?.trim() ? 'ok' : null" @toggle="open.notes = !open.notes">
        <textarea v-model="step.notes" class="textarea" placeholder="e.g. Ignore wording differences in labels. The comments of the ticket matter as much as its description." @input="changed" />
        <p class="hint">Given to the agent with the skill, every time this step runs.{{ draft.notes.trim() ? ' The notes of the whole workflow are added too.' : '' }}</p>
      </Section>
    </div>

    <footer>
      <button class="btn" @click="emit('duplicate')"><Copy :size="15" />Duplicate</button>
      <button class="btn danger" @click="emit('remove')"><Trash2 :size="15" />Delete</button>
      <span class="spacer" />
      <button class="btn navy" @click="emit('close')">Done</button>
    </footer>

    <SkillPicker v-if="picking" :skills="skills" :title="picking === 'fix' ? `If ${step.id} fails, run…` : 'Which skill does this step run?'"
      :prefer="picking === 'fix' ? /fix|retours|feedback|address|correct/ : undefined" @pick="(n) => (picking === 'fix' ? onFixSkill(n) : onSkill(n))" @read="(n) => (reading = n)" @close="picking = null" />
    <SkillReader v-if="reading" :name="reading" @close="reading = null" />
  </aside>
</template>

<style scoped>
.panel { display: flex; flex-direction: column; width: 480px; flex: none; border-left: 1px solid var(--border); background: var(--surface); min-height: 0; }
header { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--border); }
header h2 { flex: 1; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tile { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid var(--border); border-radius: 6px; color: var(--brand); }
.tile.fresh { color: var(--primary); } .tile.check { color: var(--ok); } .tile.fix { color: var(--warn); }
.scroll { flex: 1; overflow: auto; }
.issues { display: flex; gap: 8px; margin: 0; padding: 10px 18px; background: var(--warn-soft); color: var(--warn); font-size: 13px; }
.pick { display: flex; align-items: center; gap: 8px; width: 100%; height: 38px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); cursor: pointer; text-align: left; }
.pick code { flex: 1; }
.row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.fav { color: #c98a00; }
.note { display: flex; gap: 8px; padding: 10px 12px; margin-bottom: 12px; border-radius: 6px; font-size: 13px; }
.note.ok { background: var(--ok-soft); color: var(--ok); }
.note.warn { background: var(--warn-soft); color: var(--warn); }
.note .btn { margin-top: 8px; }
.args { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 40px; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-2); }
.pill { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 4px; background: var(--primary-soft); color: var(--primary); font-weight: 600; font-size: 12.5px; }
.pill button { border: 0; background: none; color: inherit; cursor: pointer; padding: 0 2px; font-size: 15px; }
.raw { margin: 8px 0 14px; font-size: 13px; }
.raw summary { cursor: pointer; color: var(--muted); margin-bottom: 6px; }
.add { display: block; margin-bottom: 8px; }
.placeholders { display: flex; flex-direction: column; gap: 6px; }
.ph { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); text-align: left; cursor: pointer; }
.ph:hover { border-color: var(--primary); }
.ph-top { display: flex; align-items: center; justify-content: space-between; }
.preview { margin-top: 12px; padding: 8px 10px; border-radius: 6px; background: var(--bar); color: #f6f1ec; overflow-x: auto; white-space: nowrap; }
.hint.warn { display: flex; gap: 6px; color: var(--warn); }
.switch { flex-direction: row; align-items: flex-start; justify-content: space-between; gap: 12px; }
.switch p { margin: 4px 0 0; }
.stepper { display: inline-flex; align-items: center; gap: 0; border: 1px solid var(--border-strong); border-radius: 6px; overflow: hidden; align-self: flex-start; }
.stepper button { display: grid; place-items: center; width: 32px; height: 32px; border: 0; background: var(--surface); cursor: pointer; }
.stepper span { min-width: 40px; text-align: center; font-weight: 600; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { height: 28px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); cursor: pointer; font-family: ui-monospace, monospace; font-size: 12.5px; }
.chip.on { border-color: var(--primary); background: var(--primary-soft); color: var(--primary); font-weight: 600; }
.case { display: flex; flex-direction: column; gap: 6px; padding: 12px; margin-bottom: 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-2); }
.case .select { flex: 1; }
footer { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-top: 1px solid var(--border); }
</style>
