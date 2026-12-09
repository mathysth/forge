<script setup lang="ts">
import { computed, ref } from 'vue';
import { Compass, RotateCcw, Save, Trash2 } from 'lucide-vue-next';
import Drawer from './Drawer.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import { api } from '../lib/api';
import { ask } from '../lib/confirm';
import { toast } from '../lib/toast';
import type { Principle } from '../lib/types';

// A new principle, or an existing one: the project's own, or one shipped with forge that saving
// copies into .forge/principles/ so the project's version replaces it.
const props = defineProps<{ principle?: Principle }>();
const emit = defineEmits<{ close: []; saved: [principles: Principle[], name: string]; deleted: [principles: Principle[], name: string] }>();

const TEMPLATE = 'Apply it to the code you **write or modify** in the change, not to untouched code.\n\n**Why:** \n\n**Check:** \n\n**Bad**\n\n```\n\n```\n\n**Good**\n\n```\n\n```';

function split(text: string) {
  const front = text.match(/^---\n([\s\S]*?)\n---\n?/);
  const fields: [string, string][] = (front?.[1] ?? '').split('\n').map((l) => l.match(/^([\w-]+):\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1], m[2]]);
  const rest = text.slice(front?.[0].length ?? 0).replace(/^\s+/, '');
  const h1 = rest.match(/^#\s+(.+)\n?/);
  return { fields, heading: h1?.[1].trim() ?? '', body: h1 ? rest.slice(h1[0].length).trim() : rest.trim() };
}

const original = props.principle ? split(props.principle.text) : null;
const field = (key: string) => original?.fields.find(([k]) => k === key)?.[1] ?? '';
const title = ref(field('title') || original?.heading || '');
const summary = ref(field('summary'));
const body = ref(original?.body ?? TEMPLATE);
const saving = ref(false);
const error = ref('');

const shipped = computed(() => props.principle?.origin === 'forge');
const name = computed(() => props.principle?.name ?? title.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 6).join('-'));
const changed = computed(() => !original || field('title') !== title.value.trim() || field('summary') !== summary.value.trim() || original.body !== body.value.trim());

function serialize() {
  const values: Record<string, string> = { id: name.value, title: title.value.trim().replace(/\n/g, ' '), summary: summary.value.trim().replace(/\n/g, ' ') };
  const fields: [string, string][] = original ? original.fields.filter(([k]) => k !== 'summary') : [['id', ''], ['applies_to', 'code written or modified in the change']];
  if (!fields.some(([k]) => k === 'title')) fields.splice(fields.findIndex(([k]) => k === 'id') + 1, 0, ['title', '']);
  if (values.summary) fields.splice(fields.findIndex(([k]) => k === 'title') + 1, 0, ['summary', '']);
  const front = fields.map(([k, v]) => `${k}: ${k in values ? values[k] : v}`);
  const heading = !original || original.heading === field('title') || !original.heading ? title.value.trim() : original.heading;
  return ['---', ...front, '---', '', `# ${heading}`, '', body.value.trim(), ''].join('\n');
}

async function save() {
  if (!title.value.trim()) return (error.value = 'Give the principle a name first.');
  if (!/^[a-z]/.test(name.value)) return (error.value = 'Start the name with a letter.');
  saving.value = true;
  error.value = '';
  try {
    const res = await api.savePrinciple(name.value, serialize(), !props.principle);
    emit('saved', res.principles, name.value);
    toast(shipped.value ? 'Saved as this project\'s version' : 'Principle saved');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const p = props.principle;
  if (!p || p.origin !== 'project') return;
  const ok = p.overrides
    ? await ask('Go back to forge\'s version?', `This project's version of "${p.title}" is deleted and forge's own is used again.`, { confirm: 'Use forge\'s version', danger: true })
    : await ask('Delete this principle?', `"${p.title}" is deleted from .forge/principles/. Claude and the design review stop applying it.`, { confirm: 'Delete', danger: true });
  if (!ok) return;
  emit('deleted', (await api.deletePrinciple(p.name)).principles, p.name);
  toast(p.overrides ? 'Back to forge\'s version' : 'Principle deleted');
}
</script>

<template>
  <Drawer :title="principle ? (shipped ? 'Customize the principle' : 'Edit the principle') : 'New principle'" :subtitle="principle ? `${principle.origin === 'forge' ? 'Shipped with forge' : `.forge/principles/${principle.name}.md`}` : undefined" :width="820" @close="emit('close')">
    <template #icon><Compass :size="18" /></template>
    <div class="form">
      <p v-if="shipped" class="note">This principle comes with forge. Saving writes a copy in <code>.forge/principles/{{ principle!.name }}.md</code> that replaces forge's version in this project only.</p>
      <label class="field">
        <span class="label">Name</span>
        <input v-model="title" class="input title" placeholder="e.g. Keep components small" />
        <span v-if="!principle && name" class="hint">Saved as <code>.forge/principles/{{ name }}.md</code></span>
      </label>
      <label class="field">
        <span class="label">In one sentence</span>
        <input v-model="summary" class="input" placeholder="e.g. A component renders; data loading and business rules live elsewhere." />
        <span class="hint">Shown in Settings. Left empty, the first sentence of the details is used.</span>
      </label>
      <div class="field">
        <span class="label">Details</span>
        <span class="hint">What Claude must do while coding, and how the design review checks it. A small bad and good example helps both.</span>
        <MarkdownEditor v-model="body" placeholder="What the principle asks for…" />
      </div>
      <p v-if="error" class="error">{{ error }}</p>
    </div>
    <template #footer>
      <button v-if="principle?.origin === 'project'" class="btn ghost danger-text" @click="remove">
        <template v-if="principle.overrides"><RotateCcw :size="15" />Use forge's version</template>
        <template v-else><Trash2 :size="15" />Delete</template>
      </button>
      <span class="grow" />
      <button class="btn" @click="emit('close')">Cancel</button>
      <button class="btn primary" :disabled="saving || !changed" @click="save"><Save :size="15" />{{ principle ? 'Save' : 'Add the principle' }}</button>
    </template>
  </Drawer>
</template>

<style scoped>
.form { display: flex; flex-direction: column; gap: 20px; padding-bottom: 24px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.label { font-size: 13px; font-weight: 600; }
.hint { font-size: 12.5px; color: var(--muted); }
.title { height: 42px; font-size: 15px; font-weight: 600; }
.note { margin: 0; padding: 10px 14px; border-radius: 8px; background: var(--primary-soft); font-size: 13px; }
.grow { flex: 1; }
.danger-text { color: var(--danger); }
</style>
