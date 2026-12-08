<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CircleCheck, CircleDashed, CircleX, Clock, FileText, FolderGit2, Inbox, LoaderCircle, Pause, Search, ShieldAlert, SkipForward } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import { api } from '../lib/api';
import { renderMarkdown } from '../lib/markdown';
import type { RunDetail, RunStatus, RunStep, RunSummary } from '../lib/types';

const route = useRoute();
const router = useRouter();
const runs = ref<RunSummary[]>([]);
const detail = ref<RunDetail | null>(null);
const query = ref('');
const file = ref<{ name: string; html: string } | null>(null);
const failure = ref('');
const selected = computed(() => (typeof route.query.run === 'string' ? route.query.run : null));

async function refresh() {
  try {
    runs.value = (await api.runs()).runs;
    if (selected.value) detail.value = await api.run(selected.value);
    failure.value = '';
  } catch (err) {
    failure.value = (err as Error).message;
  }
}
watch(selected, async (dir) => {
  file.value = null;
  detail.value = dir ? await api.run(dir).catch(() => null) : null;
});
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  refresh();
  timer = setInterval(refresh, 5000);
});
onUnmounted(() => clearInterval(timer));

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return runs.value.filter((r) => !q || `${r.ticket_ref} ${r.title ?? ''} ${r.workflow}`.toLowerCase().includes(q));
});

const STATUS: Record<RunStatus, { label: string; tone: string }> = {
  'in-progress': { label: 'In progress', tone: 'primary' },
  waiting: { label: 'Waiting for you', tone: 'warn' },
  finished: { label: 'Finished', tone: 'ok' },
  'finished-with-issues': { label: 'Finished with issues', tone: 'danger' },
  switched: { label: 'Moved to another workflow', tone: '' },
};

const current = (run: RunSummary) => run.steps.find((s) => s.status === 'pending')?.id;
function stepState(run: RunSummary, step: RunStep) {
  if (step.status === 'skipped') return 'skipped';
  if (step.verdict === 'fail') return 'fail';
  if (step.verdict === 'blocked') return 'blocked';
  if (step.status === 'done') return 'done';
  if (step.id === current(run)) return run.status === 'waiting' ? 'waiting' : 'running';
  return 'pending';
}
const reportsOf = (stepId: string) => (detail.value?.files ?? []).filter((f) => f.startsWith(`reports/${stepId}.`));
const others = computed(() => (detail.value?.files ?? []).filter((f) => !f.startsWith('reports/')));

async function openFile(name: string) {
  if (!selected.value) return;
  const { content } = await api.runFile(selected.value, name);
  file.value = { name, html: name.endsWith('.md') ? renderMarkdown(content) : `<pre>${content.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</pre>` };
}

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
const resultOf = (r: { results?: Record<string, { status: string }> }) => {
  const statuses = Object.values(r.results ?? {}).map((x) => x.status);
  if (statuses.includes('fail')) return 'fail';
  if (statuses.length && statuses.every((x) => x === 'pass')) return 'pass';
  return statuses.length ? statuses[statuses.length - 1] : 'unverified';
};
</script>

<template>
  <AppLayout>
    <div class="head">
      <h1>Runs</h1>
      <span class="hint">Read only. Start or resume a run with <code>/forge:run &lt;ticket&gt;</code> in Claude Code. Refreshes every 5 seconds.</span>
    </div>
    <p v-if="failure" class="error">{{ failure }}</p>
    <div class="split">
      <aside class="list">
        <label class="search"><Search :size="16" /><input v-model="query" placeholder="Ticket, title or workflow" /></label>
        <button v-for="run in shown" :key="run.dir" class="run" :class="{ on: run.dir === selected }" @click="router.replace({ query: { run: run.dir } })">
          <span class="dot" :class="STATUS[run.status].tone" />
          <span class="meta">
            <strong>{{ run.ticket_ref }}<span v-if="run.title" class="title"> · {{ run.title }}</span></strong>
            <span class="muted">{{ run.workflow }} · {{ STATUS[run.status].label }} · {{ ago(run.updated_at) }}</span>
          </span>
        </button>
        <div v-if="!shown.length" class="empty"><Inbox :size="24" /><p class="muted">{{ query ? 'No run matches.' : 'No run yet in this project.' }}</p></div>
      </aside>

      <section v-if="detail" class="detail">
        <header class="run-head">
          <div>
            <h2>{{ detail.run.ticket_ref }}<span v-if="detail.run.title" class="muted"> · {{ detail.run.title }}</span></h2>
            <div class="facts">
              <span class="badge" :class="STATUS[detail.run.status].tone">{{ STATUS[detail.run.status].label }}</span>
              <span class="muted">workflow <code>{{ detail.run.workflow }}</code> · base <code>{{ detail.run.base }}</code> · started {{ ago(detail.run.created_at) }}</span>
            </div>
            <p v-if="detail.run.worktree" class="muted worktree"><FolderGit2 :size="15" /><code>{{ detail.run.worktree }}</code></p>
            <p v-if="detail.run.awaiting" class="waiting"><Pause :size="15" />forge is waiting for you ({{ detail.run.awaiting.type }}). Answer in Claude Code, then <code>/forge:run {{ detail.run.ticket_ref }}</code> resumes.</p>
          </div>
        </header>

        <div class="columns">
          <ol class="timeline">
            <li v-for="(step, i) in detail.run.steps" :key="step.id" :class="stepState(detail.run, step)">
              <span class="icon">
                <CircleCheck v-if="stepState(detail.run, step) === 'done'" :size="20" />
                <CircleX v-else-if="stepState(detail.run, step) === 'fail'" :size="20" />
                <ShieldAlert v-else-if="stepState(detail.run, step) === 'blocked'" :size="20" />
                <SkipForward v-else-if="stepState(detail.run, step) === 'skipped'" :size="20" />
                <LoaderCircle v-else-if="stepState(detail.run, step) === 'running'" :size="20" class="spin" />
                <Pause v-else-if="stepState(detail.run, step) === 'waiting'" :size="20" />
                <CircleDashed v-else :size="20" />
              </span>
              <div class="step">
                <div class="line">
                  <strong>{{ i + 1 }}. {{ step.id }}</strong>
                  <code class="muted">{{ step.skill }}</code>
                  <span v-if="step.verdict" class="badge" :class="step.verdict === 'pass' ? 'ok' : 'danger'">{{ step.verdict }}</span>
                  <span v-if="step.runs > 1" class="badge"><Clock :size="12" />{{ step.runs }} runs</span>
                  <span v-if="step.model" class="badge">{{ step.model }}</span>
                  <span v-if="step.effort" class="badge">{{ step.effort }}</span>
                </div>
                <div v-if="reportsOf(step.id).length" class="reports">
                  <button v-for="r in reportsOf(step.id)" :key="r" class="btn sm" :class="{ on: file?.name === r }" @click="openFile(r)"><FileText :size="14" />{{ r.replace('reports/', '') }}</button>
                </div>
              </div>
            </li>
          </ol>

          <div class="side">
            <div v-if="detail.contract?.requirements?.length" class="card">
              <h3>Contract</h3>
              <div v-for="r in detail.contract.requirements" :key="r.id" class="req">
                <span class="badge" :class="resultOf(r) === 'pass' ? 'ok' : resultOf(r) === 'fail' ? 'danger' : ''">{{ r.id }} · {{ resultOf(r) }}</span>
                <span>{{ r.text }}</span>
              </div>
            </div>
            <div class="card">
              <h3>Files</h3>
              <button v-for="f in others" :key="f" class="file" :class="{ on: file?.name === f }" @click="openFile(f)"><FileText :size="14" />{{ f }}</button>
              <p v-if="!others.length" class="muted">Nothing written yet.</p>
            </div>
          </div>
        </div>

        <article v-if="file" class="card viewer">
          <h3>{{ file.name }}</h3>
          <div class="prose" v-html="file.html" />
        </article>
      </section>
      <section v-else class="detail placeholder muted">Pick a run to see its steps, verdicts and reports.</section>
    </div>
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: baseline; gap: 16px; margin-bottom: 18px; }
h1 { font-size: 28px; font-weight: 700; }
.split { display: grid; grid-template-columns: 340px 1fr; gap: 20px; align-items: start; }
.list { display: flex; flex-direction: column; gap: 4px; max-height: calc(100vh - 170px); overflow: auto; }
.search { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 10px; margin-bottom: 8px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); color: var(--muted); }
.search input { flex: 1; border: 0; outline: 0; background: none; }
.run { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid transparent; border-radius: 6px; background: none; text-align: left; cursor: pointer; }
.run:hover { background: var(--hover); }
.run.on { border-color: var(--primary); background: var(--primary-soft); }
.dot { width: 9px; height: 9px; margin-top: 6px; flex: none; border-radius: 50%; background: var(--border-strong); }
.dot.ok { background: var(--ok); } .dot.danger { background: var(--danger); } .dot.warn { background: #e5a00d; } .dot.primary { background: var(--primary); }
.meta { display: flex; flex-direction: column; min-width: 0; }
.meta strong, .meta .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta .muted { font-size: 12.5px; }
.title { font-weight: 400; }
.empty { display: flex; flex-direction: column; align-items: center; padding: 40px 0; color: var(--muted); }
.detail { min-width: 0; }
.placeholder { padding: 60px; text-align: center; border: 1px dashed var(--border-strong); border-radius: 8px; }
.run-head { padding: 18px 20px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); margin-bottom: 16px; }
.run-head h2 { font-size: 18px; }
.facts { display: flex; align-items: center; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
.worktree, .waiting { display: flex; align-items: center; gap: 6px; margin: 8px 0 0; }
.waiting { color: var(--warn); }
.columns { display: grid; grid-template-columns: 1fr 340px; gap: 16px; align-items: start; }
.timeline { list-style: none; margin: 0; padding: 16px 20px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); }
.timeline li { position: relative; display: flex; gap: 12px; padding-bottom: 18px; }
.timeline li:not(:last-child)::before { content: ''; position: absolute; left: 9.5px; top: 24px; bottom: 2px; border-left: 2px solid var(--border); }
.icon { color: var(--border-strong); flex: none; }
.done .icon { color: var(--ok); } .fail .icon { color: var(--danger); } .blocked .icon { color: var(--warn); }
.running .icon { color: var(--primary); } .waiting .icon { color: #e5a00d; }
.skipped { opacity: .6; }
.step { flex: 1; min-width: 0; }
.line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.reports { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.btn.on, .file.on { border-color: var(--primary); color: var(--primary); }
.spin { animation: spin 1.2s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.side { display: flex; flex-direction: column; gap: 16px; }
.card { padding: 14px 16px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); }
.card h3 { font-size: 14px; margin-bottom: 10px; }
.req { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-top: 1px solid var(--border); font-size: 13px; }
.req .badge { align-self: flex-start; }
.file { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: 1px solid transparent; border-radius: 6px; background: none; cursor: pointer; text-align: left; font-family: ui-monospace, monospace; font-size: 12.5px; }
.file:hover { background: var(--hover); }
.viewer { margin-top: 16px; }
</style>
