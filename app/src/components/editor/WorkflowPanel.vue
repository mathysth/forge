<script setup lang="ts">
import { ask } from '../../lib/confirm';
import { computed, ref } from 'vue';
import { Copy, Download, FolderOpen, Minus, Plus, Settings2, Share2, Trash2, X } from 'lucide-vue-next';
import FolderBrowser from '../FolderBrowser.vue';
import Segmented from '../Segmented.vue';
import { useEditor } from '../../lib/editor';
import type { InputValue } from '../../lib/types';

const emit = defineEmits<{ close: []; duplicate: []; copy: []; export: []; remove: [] }>();
const editor = useEditor();
const { draft, fileName, current, changed, state } = editor;
const browsing = ref(false);
const template = ref(state.value?.presets.find((p) => p.name === draft.value.name)?.id ?? state.value?.presets[0]?.id ?? '');
const checks = computed(() => draft.value.steps.filter((s) => s.verdict).map((s) => s.id));
const fixable = computed(() => draft.value.steps.filter((s) => !s.verdict).map((s) => s.id));

function rename(value: string) {
  fileName.value = value.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  changed();
}
function setInput(value: InputValue) {
  draft.value.input = value;
  changed();
}
async function updateFromTemplate() {
  const preset = state.value?.presets.find((p) => p.id === template.value);
  if (!preset || !(await ask('Update from the template?', `The steps and retry loops of ${fileName.value} are replaced with the latest "${preset.name}" template. Steps you added yourself are dropped. Nothing is saved until you click Save.`, { confirm: 'Update steps' }))) return;
  editor.applyTemplate(preset.id);
}
function addLoop() {
  let n = draft.value.loops.length + 1;
  while (draft.value.loops.some((l) => l.id === `retry-${n}`)) n++;
  draft.value.loops.push({ id: `retry-${n}`, checks: [], fix: '', max: 2 });
  changed();
}
function toggleCheck(loop: { checks: string[] }, id: string) {
  loop.checks = loop.checks.includes(id) ? loop.checks.filter((c) => c !== id) : [...loop.checks, id];
  changed();
}
function bump(loop: { max: number }, by: number) {
  loop.max = Math.min(5, Math.max(1, Number(loop.max) + by));
  changed();
}
</script>

<template>
  <aside class="panel">
    <header>
      <span class="tile"><Settings2 :size="18" /></span>
      <h2>Workflow settings</h2>
      <button class="btn ghost icon sm" aria-label="Close" @click="emit('close')"><X :size="18" /></button>
    </header>
    <div class="scroll">
      <div class="field">
        <label for="wf-file">Name</label>
        <input id="wf-file" class="input mono" :value="fileName" @input="rename(($event.target as HTMLInputElement).value)" />
        <span class="hint">Saved as .forge/workflows/{{ fileName || '…' }}.json. Run it with <code>/forge:run {{ draft.input === 'merge-request' ? '!2345' : draft.input === 'text' ? '&quot;what the ticket is about&quot;' : '1794' }} --workflow {{ fileName || '…' }}</code>.</span>
      </div>
      <div class="field">
        <label for="wf-title">Title</label>
        <input id="wf-title" v-model="draft.name" class="input" placeholder="e.g. Full forge chain" @input="changed" />
      </div>
      <div class="field">
        <label for="wf-path">Path</label>
        <div class="row">
          <input id="wf-path" v-model="draft.path" class="input mono" placeholder="this project" list="wf-folders" spellcheck="false" @input="changed" />
          <button class="btn" @click="browsing = true"><FolderOpen :size="16" />Browse</button>
        </div>
        <datalist id="wf-folders"><option v-for="f in state?.folders ?? []" :key="f" :value="f" /></datalist>
        <span class="hint">The repository this workflow works on. Empty: this one. forge must be installed there.</span>
      </div>
      <div class="field">
        <span class="label">Starts from</span>
        <Segmented :model-value="draft.input" :options="[{ value: 'ticket', label: 'A ticket' }, { value: 'merge-request', label: 'A merge request' }, { value: 'text', label: 'A description' }]" @update:model-value="setInput" />
        <span class="hint">{{ draft.input === 'merge-request' ? 'Give /forge:run a merge request link or !123 and forge picks this workflow.' : draft.input === 'text' ? 'Give /forge:run a description in quotes, e.g. to create the ticket first.' : 'Give /forge:run a ticket number, key or link.' }}</span>
      </div>
      <div class="field">
        <label for="wf-desc">Description</label>
        <textarea id="wf-desc" v-model="draft.description" class="textarea" placeholder="What this workflow is for" @input="changed" />
        <span class="hint">For you, and for forge when it picks a workflow. Not given to the steps.</span>
      </div>
      <div class="field">
        <label for="wf-notes">Notes for every step</label>
        <textarea id="wf-notes" v-model="draft.notes" class="textarea" placeholder="e.g. Never touch the legacy/ folder. Write reports in French." @input="changed" />
        <span class="hint">Given to the agent at every step, before the step's own notes.</span>
      </div>
      <div v-if="draft.steps.length && state?.presets.length" class="field">
        <label for="wf-template">Update from a forge template</label>
        <div class="row">
          <select id="wf-template" v-model="template" class="select"><option v-for="p in state.presets" :key="p.id" :value="p.id">{{ p.name }}</option></select>
          <button class="btn" @click="updateFromTemplate">Update</button>
        </div>
        <span class="hint">Replaces the steps and retry loops with the latest version of the template. Name, path, description and notes stay.</span>
      </div>

      <div class="loops">
        <div class="loops-head"><span class="label">Retry loops</span><button class="btn ghost sm" @click="addLoop"><Plus :size="14" />Add</button></div>
        <p class="hint">When a check fails, a fix step runs, then the check runs again, a limited number of times. Quickest way: the “If it fails” button next to a check.</p>
        <div v-for="(loop, i) in draft.loops" :key="loop.id" class="loop">
          <span class="label">When one of these checks fails</span>
          <div class="chips">
            <button v-for="id in checks" :key="id" class="chip" :class="{ on: loop.checks.includes(id) }" @click="toggleCheck(loop, id)">{{ id }}</button>
            <span v-if="!checks.length" class="hint">No check in this workflow yet.</span>
          </div>
          <span class="label">run this step to fix it</span>
          <select v-model="loop.fix" class="select" @change="changed"><option value="">Choose…</option><option v-for="id in fixable" :key="id" :value="id">{{ id }}</option></select>
          <span class="label">then check again, at most</span>
          <div class="row">
            <div class="stepper"><button aria-label="Fewer" @click="bump(loop, -1)"><Minus :size="14" /></button><span>{{ loop.max }}×</span><button aria-label="More" @click="bump(loop, 1)"><Plus :size="14" /></button></div>
            <span class="spacer" />
            <button class="btn ghost icon danger" title="Remove loop" @click="draft.loops.splice(i, 1), changed()"><Trash2 :size="16" /></button>
          </div>
        </div>
        <p v-if="!draft.loops.length" class="hint">No retry loop: a failing check is only reported.</p>
      </div>
    </div>
    <footer>
      <button class="btn sm" :disabled="!draft.steps.length" @click="emit('duplicate')"><Copy :size="15" />Duplicate</button>
      <button class="btn sm" :disabled="!draft.steps.length" title="Install a copy in another project" @click="emit('copy')"><Share2 :size="15" />Copy to a project</button>
      <button class="btn sm" :disabled="!draft.steps.length" title="Download it, to send to a colleague (forge add <file>)" @click="emit('export')"><Download :size="15" />Export</button>
      <button v-if="current" class="btn sm danger" @click="emit('remove')"><Trash2 :size="15" />Delete</button>
    </footer>
    <FolderBrowser v-if="browsing" :start="draft.path || '..'" @pick="(p) => ((draft.path = p), (browsing = false), changed())" @close="browsing = false" />
  </aside>
</template>

<style scoped>
.panel { display: flex; flex-direction: column; width: 480px; flex: none; border-left: 1px solid var(--border); background: var(--surface); min-height: 0; }
header { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--border); }
header h2 { flex: 1; font-size: 16px; }
.tile { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid var(--border); border-radius: 6px; color: var(--muted); }
.scroll { flex: 1; overflow: auto; padding: 18px 20px; }
.row { display: flex; gap: 8px; align-items: center; }
.row .select, .row .input { flex: 1; }
.loops { border-top: 1px solid var(--border); padding-top: 16px; }
.loops-head { display: flex; align-items: center; justify-content: space-between; }
.loop { display: flex; flex-direction: column; gap: 8px; padding: 12px; margin-top: 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-2); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { height: 28px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); cursor: pointer; font-family: ui-monospace, monospace; font-size: 12.5px; }
.chip.on { border-color: var(--primary); background: var(--primary-soft); color: var(--primary); font-weight: 600; }
.stepper { display: inline-flex; align-items: center; border: 1px solid var(--border-strong); border-radius: 6px; overflow: hidden; }
.stepper button { display: grid; place-items: center; width: 32px; height: 32px; border: 0; background: var(--surface); cursor: pointer; }
.stepper span { min-width: 40px; text-align: center; font-weight: 600; }
footer { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
