<script setup lang="ts">
import { computed, ref } from 'vue';
import Modal from './Modal.vue';
import Segmented from './Segmented.vue';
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
const problem = computed(() => {
  if (!name.value) return '';
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(name.value)) return 'Use lowercase letters, digits and hyphens, starting with a letter.';
  if (props.existing.includes(name.value)) return `"${name.value}" already exists.`;
  return '';
});
const submit = () => name.value && !problem.value && emit('create', name.value, input.value, props.source ? null : preset.value);
</script>

<template>
  <Modal :title="source ? `Duplicate ${source.name}` : 'Create a workflow'" :wide="!source" @close="emit('close')">
    <form @submit.prevent="submit">
      <div class="field">
        <label for="wf-name">Name</label>
        <input id="wf-name" v-model.trim="name" class="input mono" :class="{ bad: problem }" placeholder="dev" autofocus
          @input="name = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-')" />
        <span class="hint" :class="{ error: problem }">{{ problem || `Saved as .forge/workflows/${name || '…'}.json` }}</span>
      </div>
      <div class="field">
        <span class="label">Starts from</span>
        <Segmented v-model="input" :options="[{ value: 'ticket', label: 'A ticket' }, { value: 'merge-request', label: 'A merge request' }]" />
      </div>
      <div v-if="!source" class="field">
        <span class="label">Start with</span>
        <div class="templates">
          <button v-for="p in presets" :key="p.id" type="button" class="template" :class="{ on: preset === p.id }" @click="preset = p.id">
            <strong>{{ p.name }}</strong>
            <span class="muted">{{ p.description }}</span>
            <span class="chain"><span v-for="s in p.workflow.steps" :key="s.id" class="badge">{{ s.id }}</span></span>
          </button>
          <button type="button" class="template" :class="{ on: preset === null }" @click="preset = null">
            <strong>Empty workflow</strong>
            <span class="muted">Build every step yourself.</span>
          </button>
        </div>
      </div>
    </form>
    <template #footer>
      <button class="btn" @click="emit('close')">Cancel</button>
      <button class="btn primary" :disabled="!name || !!problem" @click="submit">{{ source ? 'Duplicate' : 'Create' }}</button>
    </template>
  </Modal>
</template>

<style scoped>
.templates { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.template { display: flex; flex-direction: column; gap: 6px; padding: 14px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); text-align: left; cursor: pointer; }
.template:hover { border-color: var(--border-strong); }
.template.on { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); background: var(--primary-soft); }
.chain { display: flex; flex-wrap: wrap; gap: 4px; }
</style>
