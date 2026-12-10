<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { FilePlus2, GitMerge, LayoutTemplate, PenLine, RefreshCw, ShieldCheck, Ticket, Zap } from 'lucide-vue-next';
import Modal from './Modal.vue';
import type { InputValue, Preset } from '../lib/types';

// Without a source it creates a workflow from a template (or empty); with one it duplicates it.
const props = defineProps<{ existing: string[]; presets: Preset[]; source?: { name: string; input: InputValue } }>();
const emit = defineEmits<{ create: [name: string, input: InputValue, preset: string | null]; close: [] }>();

function suggestion() {
  if (!props.source) return props.existing.length ? '' : 'dev';
  let name = `${props.source.name}-copy`;
  for (let n = 2; props.existing.includes(name); n++) name = `${props.source.name}-copy-${n}`;
  return name.slice(0, 40);
}
const name = ref(suggestion());
const input = ref<InputValue>(props.source?.input ?? 'ticket');
const preset = ref<string | null>(props.presets[0]?.id ?? null);
const chosen = computed(() => props.presets.find((p) => p.id === preset.value) ?? null);
// A template that starts from a merge request or a description sets what the workflow starts from.
watch(chosen, (p) => p && !props.source && (input.value = p.workflow.input ?? 'ticket'), { immediate: true });
const problem = computed(() => {
  if (!name.value) return '';
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(name.value)) return 'Lowercase letters, digits and hyphens, starting with a letter.';
  if (props.existing.includes(name.value)) return `"${name.value}" already exists.`;
  return '';
});
const submit = () => name.value && !problem.value && emit('create', name.value, input.value, props.source ? null : preset.value);
const retried = (id: string) => chosen.value?.workflow.loops?.find((l) => l.checks.includes(id));
const isFix = (id: string) => chosen.value?.workflow.loops?.some((l) => l.fix === id);
</script>

<template>
  <Modal :title="source ? `Duplicate ${source.name}` : 'New workflow'" :wide="!source" @close="emit('close')">
    <div :class="source ? 'simple' : 'split'">
      <div class="left">
        <template v-if="!source">
          <span class="label">Start from</span>
          <div class="templates">
            <button v-for="p in presets" :key="p.id" type="button" class="template" :class="{ on: preset === p.id }" @click="preset = p.id">
              <span class="icon"><LayoutTemplate :size="17" /></span>
              <span class="text"><strong>{{ p.name }}</strong><span>{{ p.description }}</span></span>
            </button>
            <button type="button" class="template" :class="{ on: preset === null }" @click="preset = null">
              <span class="icon blank"><FilePlus2 :size="17" /></span>
              <span class="text"><strong>Blank</strong><span>Add every step yourself.</span></span>
            </button>
          </div>
        </template>

        <form class="form" @submit.prevent="submit">
          <div class="field">
            <label for="wf-name">Name</label>
            <input id="wf-name" v-model.trim="name" class="input mono" :class="{ bad: problem }" placeholder="dev" autofocus
              @input="name = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-')" />
            <span class="hint" :class="{ error: problem }">{{ problem || `You will run it with /forge:run --workflow ${name || '…'}` }}</span>
          </div>
          <div class="field">
            <span class="label">It starts from</span>
            <div class="inputs">
              <button type="button" class="in" :class="{ on: input === 'ticket' }" @click="input = 'ticket'"><Ticket :size="16" />A ticket</button>
              <button type="button" class="in" :class="{ on: input === 'merge-request' }" @click="input = 'merge-request'"><GitMerge :size="16" />A merge request</button>
              <button type="button" class="in" :class="{ on: input === 'text' }" @click="input = 'text'"><PenLine :size="16" />A description</button>
            </div>
          </div>
        </form>
      </div>

      <div v-if="!source" class="right">
        <template v-if="chosen">
          <span class="label">{{ chosen.workflow.steps.length }} steps</span>
          <ol class="flow">
            <li v-for="(s, i) in chosen.workflow.steps" :key="s.id" :class="{ fix: isFix(s.id) }">
              <span class="tile" :class="s.verdict ? 'check' : isFix(s.id) ? 'fixer' : ''">
                <ShieldCheck v-if="s.verdict" :size="14" /><RefreshCw v-else-if="isFix(s.id)" :size="14" /><Zap v-else :size="14" />
              </span>
              <span class="step"><strong>{{ i + 1 }}. {{ s.id }}</strong><code>{{ s.skill }}</code></span>
              <span v-if="retried(s.id)" class="tag">fixed by {{ retried(s.id)!.fix }}</span>
              <span v-else-if="isFix(s.id)" class="tag">only if a check fails</span>
            </li>
          </ol>
        </template>
        <div v-else class="blank-preview">
          <FilePlus2 :size="28" />
          <strong>An empty canvas</strong>
          <span>Add steps with + and pick the skill each one runs.</span>
        </div>
      </div>
    </div>
    <template #footer>
      <button class="btn" @click="emit('close')">Cancel</button>
      <button class="btn primary" :disabled="!name || !!problem" @click="submit">{{ source ? 'Duplicate' : 'Create workflow' }}</button>
    </template>
  </Modal>
</template>

<style scoped>
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; min-height: 420px; }
.left { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.label { font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.templates { display: flex; flex-direction: column; gap: 6px; }
.template { display: flex; align-items: flex-start; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); text-align: left; cursor: pointer; }
.template:hover { border-color: var(--border-strong); }
.template.on { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); background: var(--primary-soft); }
.icon { display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 8px; background: #fff0e8; color: var(--brand); }
.icon.blank { background: var(--surface-2); color: var(--muted); }
.text { display: flex; flex-direction: column; min-width: 0; }
.text span { font-size: 12.5px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.form { margin-top: 10px; padding-top: 16px; border-top: 1px solid var(--border); }
.inputs { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
.in { display: flex; align-items: center; justify-content: center; gap: 8px; height: 38px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); cursor: pointer; font-weight: 500; padding: 0 12px; white-space: nowrap; }
.in.on { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); background: var(--primary-soft); color: var(--primary); }
.right { display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: 10px; background-color: var(--canvas); background-image: radial-gradient(var(--border-strong) 1px, transparent 1px); background-size: 18px 18px; min-width: 0; overflow: auto; }
.flow { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; position: relative; }
.flow li { position: relative; display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow); }
.flow li:not(:last-child)::after { content: ''; position: absolute; left: 22px; bottom: -15px; height: 14px; border-left: 1px dashed var(--border-strong); }
.flow li.fix { margin-left: 28px; border-style: dashed; }
.tile { display: grid; place-items: center; flex: 0 0 24px; height: 24px; border-radius: 6px; background: #fff0e8; color: var(--brand); }
.tile.check { background: var(--ok-soft); color: var(--ok); }
.tile.fixer { background: var(--warn-soft); color: var(--warn); }
.step { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.step strong { font-size: 13px; }
.step code { font-size: 11.5px; color: var(--muted); }
.tag { font-size: 11px; color: var(--muted); white-space: nowrap; }
.blank-preview { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: var(--muted); text-align: center; }
.blank-preview strong { color: var(--text); }
</style>
