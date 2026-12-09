<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Save, Sparkles, Trash2 } from 'lucide-vue-next';
import Drawer from './Drawer.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import Segmented from './Segmented.vue';
import { api } from '../lib/api';
import { ask } from '../lib/confirm';
import { toast } from '../lib/toast';
import type { LearnedRule, Learning } from '../lib/types';

// Either an existing rule to change, or a new one seeded from a pattern of the Learning page.
const props = defineProps<{ rule?: LearnedRule; seed?: { kind: 'mistake' | 'default'; evidence: string[]; about: string } }>();
const emit = defineEmits<{ close: []; saved: [learning: Learning, file: string] }>();

const TEMPLATES = {
  mistake: '**Why:** \n\n**Bad**\n\n```\n\n```\n\n**Good**\n\n```\n\n```',
  default: '**Why:** \n\n**When:** \n\n**Default:** ',
};
const split = (text: string) => {
  const front = text.match(/^---\n[\s\S]*?\n---\n/)?.[0] ?? '';
  const rest = text.slice(front.length).replace(/^\s+/, '');
  const h1 = rest.match(/^#\s+(.+)\n?/);
  return { front, title: h1?.[1].trim() ?? '', body: h1 ? rest.slice(h1[0].length).trim() : rest.trim() };
};

const original = props.rule ? split(props.rule.text) : null;
const kind = ref<'mistake' | 'default'>(props.seed?.kind ?? 'mistake');
const title = ref(original?.title ?? '');
const body = ref(original?.body ?? TEMPLATES[kind.value]);
const saving = ref(false);
const error = ref('');
watch(kind, (k, old) => {
  if (!props.rule && body.value.trim() === TEMPLATES[old].trim()) body.value = TEMPLATES[k];
});
const id = computed(() => title.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 7).join('-'));
const changed = computed(() => !original || original.title !== title.value.trim() || original.body !== body.value.trim());

async function save() {
  if (!title.value.trim()) return (error.value = 'Write the rule in one sentence first.');
  saving.value = true;
  error.value = '';
  try {
    if (props.rule) {
      const text = `${original!.front}\n# ${title.value.trim()}\n\n${body.value.trim()}\n`;
      emit('saved', await api.editRule(props.rule.file, text), props.rule.file);
      toast('Rule saved');
    } else {
      const res = await api.writeRule({ id: /^[a-z]/.test(id.value) ? id.value : `rule-${id.value}`, title: title.value, body: body.value, evidence: props.seed?.evidence ?? [] });
      emit('saved', res, res.file);
      toast('Rule added: every next run follows it');
    }
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
async function remove() {
  if (!props.rule) return;
  if (!(await ask('Delete this rule?', `"${props.rule.title}" is deleted and the next runs no longer follow it. forge may write it again if the same problem keeps coming back.`, { confirm: 'Delete', danger: true }))) return;
  emit('saved', await api.deleteRule(props.rule.file), '');
  toast('Rule deleted');
}
</script>

<template>
  <Drawer :title="rule ? 'Edit the rule' : 'New rule'" :subtitle="rule ? rule.file : seed ? `From: ${seed.about}` : undefined" :width="820" @close="emit('close')">
    <template #icon><Sparkles :size="18" /></template>
    <div class="form">
      <div v-if="!rule" class="field">
        <span class="label">What kind of rule</span>
        <Segmented v-model="kind" :options="[{ value: 'mistake', label: 'A mistake not to make again' }, { value: 'default', label: 'An answer to stop asking' }]" />
      </div>
      <label class="field">
        <span class="label">The rule, in one sentence</span>
        <input v-model="title" class="input title" :placeholder="kind === 'default' ? 'e.g. Keep the scope to the ticket: never refactor nearby code' : 'e.g. Run the linter on changed files before handing over to verify'" />
        <span v-if="!rule && id" class="hint">Saved as <code>{{ id }}.md</code></span>
      </label>
      <div class="field">
        <span class="label">Details</span>
        <span class="hint">{{ kind === 'default' && !rule ? 'Why, when the question comes up, and what to do without asking.' : 'Why it matters, and a small bad and good example.' }} Keep it general: no ticket text or customer data, the file can be shared with your team.</span>
        <MarkdownEditor v-model="body" placeholder="Why this rule exists…" />
      </div>
      <p v-if="error" class="error">{{ error }}</p>
    </div>
    <template #footer>
      <button v-if="rule" class="btn ghost danger-text" @click="remove"><Trash2 :size="15" />Delete</button>
      <span class="grow" />
      <button class="btn" @click="emit('close')">Cancel</button>
      <button class="btn primary" :disabled="saving || !changed" @click="save"><Save :size="15" />{{ rule ? 'Save' : 'Add the rule' }}</button>
    </template>
  </Drawer>
</template>

<style scoped>
.form { display: flex; flex-direction: column; gap: 20px; padding-bottom: 24px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.label { font-size: 13px; font-weight: 600; }
.hint { font-size: 12.5px; color: var(--muted); }
.title { height: 42px; font-size: 15px; font-weight: 600; }
.grow { flex: 1; }
.danger-text { color: var(--danger); }
</style>
