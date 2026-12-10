<script setup lang="ts">
import { ask } from '../lib/confirm';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Copy, Download, Ellipsis, FolderOpen, Pencil, Plus, Search, Share2, Trash2, Upload, Zap } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import CopyDialog from '../components/CopyDialog.vue';
import NewWorkflowDialog from '../components/NewWorkflowDialog.vue';
import Toggle from '../components/Toggle.vue';
import { api } from '../lib/api';
import { downloadWorkflow, pickWorkflowFile } from '../lib/files';
import { useAppState } from '../lib/state';
import { toast } from '../lib/toast';
import type { InputValue, NamedWorkflow } from '../lib/types';

const props = defineProps<{ creating?: boolean }>();
const router = useRouter();
const { state, applyWorkflows } = useAppState();
const query = ref('');
const menu = ref<string | null>(null);
const duplicating = ref<NamedWorkflow | null>(null);
const copying = ref<NamedWorkflow | null>(null);
const creating = computed({
  get: () => !!props.creating,
  set: (open) => router.push(open ? '/workflows/new' : '/workflows'),
});

const rows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return (state.value?.workflows ?? []).filter(({ name, workflow }) =>
    !q || name.includes(q) || (workflow.name || '').toLowerCase().includes(q) || (workflow.description || '').toLowerCase().includes(q));
});
const names = computed(() => (state.value?.workflows ?? []).map((w) => w.name));

async function run<T>(action: () => Promise<T>, done?: (result: T) => void) {
  try {
    const result = await action();
    done?.(result);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}

const makeDefault = (name: string) => run(() => api.setDefault(name), (answer) => {
  applyWorkflows(answer);
  toast(`${name} is now the default workflow`);
});

async function remove(name: string) {
  menu.value = null;
  if (!(await ask(`Delete ${name}?`, `The file .forge/workflows/${name}.json is removed. Runs already made with it stay.`, { confirm: 'Delete workflow', danger: true }))) return;
  run(() => api.remove(name), (answer) => {
    applyWorkflows(answer);
    toast(`Deleted ${name}`);
  });
}

function create(name: string, input: InputValue, preset: string | null) {
  router.push({ path: `/workflows/${name}`, query: { new: '1', input, ...(preset ? { preset } : {}) } });
}

const duplicate = (source: NamedWorkflow, name: string, input: InputValue) => run(() => api.save(name, { ...source.workflow, input }), (answer) => {
  applyWorkflows(answer);
  duplicating.value = null;
  router.push(`/workflows/${name}`);
});

const importFile = () => run(async () => {
  const file = await pickWorkflowFile();
  if (!file) return null;
  let name = file.name;
  while (names.value.includes(name) || !/^[a-z][a-z0-9-]{0,39}$/.test(name)) {
    const answer = prompt(names.value.includes(name) ? `A workflow named ${name} already exists. Name for the imported one:` : 'Name for the imported workflow (lowercase letters, digits, hyphens):', `${name || 'workflow'}-imported`);
    if (!answer) return null;
    name = answer.trim().toLowerCase();
  }
  const answer = await api.save(name, file.workflow);
  applyWorkflows(answer);
  return name;
}, (name) => name && toast(`${name} imported`));

const inputLabel = (input?: InputValue) => (input === 'merge-request' ? 'Merge request' : input === 'text' ? 'Description' : 'Ticket');
</script>

<template>
  <AppLayout>
    <div class="head">
      <h1>Workflows</h1>
      <span class="spacer" />
      <button class="btn" @click="importFile"><Upload :size="16" />Import</button>
      <button class="btn primary" @click="creating = true"><Plus :size="16" />Create</button>
    </div>
    <div class="toolbar">
      <label class="search"><Search :size="16" /><input v-model="query" placeholder="Search by name or description" /></label>
    </div>

    <table v-if="rows.length" class="table">
      <thead>
        <tr><th>Name</th><th>Steps</th><th>Starts from</th><th>Runs in</th><th>Default</th><th /></tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.name" @click="router.push(`/workflows/${row.name}`)">
          <td>
            <div class="name">
              <Zap :size="16" class="bolt" />
              <div>
                <strong>{{ row.workflow.name || row.name }}</strong>
                <div class="muted sub"><code>{{ row.name }}.json</code><span v-if="row.workflow.description"> · {{ row.workflow.description }}</span></div>
              </div>
            </div>
          </td>
          <td>
            <div class="chain">
              <span v-for="s in row.workflow.steps.slice(0, 4)" :key="s.id" class="badge">{{ s.id }}</span>
              <span v-if="row.workflow.steps.length > 4" class="badge">+{{ row.workflow.steps.length - 4 }}</span>
            </div>
          </td>
          <td>{{ inputLabel(row.workflow.input) }}</td>
          <td class="path"><FolderOpen :size="15" /><span>{{ row.workflow.path || 'This project' }}</span></td>
          <td @click.stop><Toggle :model-value="state?.default === row.name" :disabled="state?.default === row.name" label="Default workflow" @update:model-value="makeDefault(row.name)" /></td>
          <td class="actions" @click.stop>
            <button class="btn ghost icon sm" aria-label="More" @click="menu = menu === row.name ? null : row.name"><Ellipsis :size="18" /></button>
            <div v-if="menu === row.name" class="menu" @mouseleave="menu = null">
              <button @click="router.push(`/workflows/${row.name}`)"><Pencil :size="15" />Edit</button>
              <button @click="(duplicating = row), (menu = null)"><Copy :size="15" />Duplicate</button>
              <button @click="(copying = row), (menu = null)"><Share2 :size="15" />Copy to a project</button>
              <button @click="downloadWorkflow(row.name, row.workflow), (menu = null)"><Download :size="15" />Export</button>
              <button class="danger" @click="remove(row.name)"><Trash2 :size="15" />Delete</button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-else class="empty">
      <Zap :size="28" class="bolt" />
      <h2>{{ query ? 'No workflow matches' : 'No workflow yet' }}</h2>
      <p class="muted">A workflow is the chain of steps forge runs on a ticket: read it, plan, code, check, fix, report.</p>
      <button v-if="!query" class="btn primary" @click="creating = true"><Plus :size="16" />Create your first workflow</button>
    </div>

    <NewWorkflowDialog v-if="creating && state" :existing="names" :presets="state.presets" @create="create" @close="creating = false" />
    <NewWorkflowDialog v-if="duplicating && state" :existing="names" :presets="[]" :source="{ name: duplicating.name, input: duplicating.workflow.input || 'ticket' }"
      @create="(name, input) => duplicating && duplicate(duplicating, name, input)" @close="duplicating = null" />
    <CopyDialog v-if="copying && state" :name="copying.name" :workflow="copying.workflow" :folders="state.folders" @close="copying = null" />
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 18px; }
h1 { font-size: 28px; font-weight: 700; letter-spacing: -.01em; }
.toolbar { display: flex; gap: 8px; margin-bottom: 14px; }
.search { display: flex; align-items: center; gap: 8px; width: 320px; height: 36px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); color: var(--muted); }
.search input { flex: 1; border: 0; outline: 0; background: none; }
.table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 13px; font-weight: 600; padding: 10px 12px; border-bottom: 1px solid var(--border); }
td { padding: 12px; border-bottom: 1px solid var(--border); vertical-align: middle; }
tbody tr { cursor: pointer; }
tbody tr:hover { background: var(--surface); }
.name { display: flex; align-items: flex-start; gap: 10px; min-width: 260px; }
.bolt { color: var(--brand); flex: none; margin-top: 2px; }
.sub { font-size: 12.5px; max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chain { display: flex; flex-wrap: wrap; gap: 4px; }
.path { color: var(--muted); }
.path > * { vertical-align: middle; }
.path svg { margin-right: 6px; }
.actions { position: relative; width: 48px; }
.menu { position: absolute; right: 8px; top: 40px; z-index: 10; min-width: 200px; padding: 6px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-lg); }
.menu button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px; background: none; cursor: pointer; text-align: left; }
.menu button:hover { background: var(--hover); }
.menu .danger { color: var(--danger); }
.empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 64px 0; text-align: center; }
.empty h2 { font-size: 18px; }
.empty p { max-width: 420px; margin: 0; }
</style>
