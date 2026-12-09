<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Archive, ArchiveRestore, ArrowLeft, BookOpen, Brain, ChevronRight, CircleCheck, CircleDashed, CircleX, Clock, Copy, FileText, FolderGit2, GitBranch, Inbox, LoaderCircle, Pause, RotateCcw, Search, ShieldAlert, SkipForward, Trash2, Workflow } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import Drawer from '../components/Drawer.vue';
import { api } from '../lib/api';
import { ask } from '../lib/confirm';
import { renderMarkdown } from '../lib/markdown';
import { toast } from '../lib/toast';
import type { Learning, RunDetail, RunStatus, RunStep, RunSummary } from '../lib/types';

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
const learning = ref<Learning | null>(null);
const lessonsHtml = ref('');
watch(selected, async (dir) => {
  file.value = null;
  lessonsHtml.value = '';
  detail.value = dir ? await api.run(dir).catch(() => null) : null;
  if (!dir) return;
  learning.value = await api.learning().catch(() => null);
  const lessons = learning.value?.runs.find((r) => r.dir === dir)?.lessons;
  if (lessons) lessonsHtml.value = await renderMarkdown(lessons);
}, { immediate: true });
const learned = computed(() => {
  const dir = selected.value;
  if (!dir || !learning.value) return null;
  return { run: learning.value.runs.find((r) => r.dir === dir) ?? null, rules: learning.value.rules.filter((r) => r.evidence.includes(dir)), enabled: learning.value.enabled };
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

const filter = ref<'all' | 'active' | 'done' | 'issues' | 'archived'>('all');
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'issues', label: 'With issues' },
  { id: 'done', label: 'Finished' },
  { id: 'archived', label: 'Archived' },
] as const;
type Filter = typeof filter.value;
const matches = (f: Filter, r: RunSummary) =>
  f === 'archived' ? !!r.archived : !r.archived && (f === 'all' || (f === 'active' && (r.status === 'in-progress' || r.status === 'waiting'))
  || (f === 'issues' && r.status === 'finished-with-issues') || (f === 'done' && r.status === 'finished'));
const listed = computed(() => shown.value.filter((r) => matches(filter.value, r)));
const progress = (r: RunSummary) => {
  const steps = r.steps.filter((s) => s.status !== 'skipped');
  return { done: steps.filter((s) => s.status === 'done').length, total: steps.length };
};
const isMr = (r: RunSummary) => r.ticket_ref.startsWith('!');
function outcome(r: RunSummary): { text: string; tone: string } {
  const bad = r.steps.find((st) => st.verdict === 'fail') ?? r.steps.find((st) => st.verdict === 'blocked');
  const now = current(r);
  if (r.status === 'switched') return { text: 'Moved to another workflow', tone: '' };
  if (r.status === 'waiting') return { text: `Waiting for you at ${now ?? 'a step'}`, tone: 'warn' };
  if (r.status === 'in-progress') return { text: `Running ${now ?? ''}`.trim(), tone: 'primary' };
  if (bad?.verdict === 'fail') return { text: `${bad.id} found problems`, tone: 'danger' };
  if (bad?.verdict === 'blocked') return { text: `${bad.id} could not check`, tone: 'warn' };
  const checks = r.steps.filter((st) => st.verdict === 'pass').length;
  return { text: checks ? `${checks} check${checks > 1 ? 's' : ''} passed` : 'Done', tone: 'ok' };
}
function day(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}
const groups = computed(() => {
  const out: { day: string; runs: RunSummary[] }[] = [];
  for (const r of listed.value) {
    const label = day(r.updated_at);
    if (out.at(-1)?.day !== label) out.push({ day: label, runs: [] });
    out.at(-1)!.runs.push(r);
  }
  return out;
});
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const open = (dir: string | null) => router.replace({ query: dir ? { run: dir } : {} });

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
const STEP_LABEL: Record<string, string> = { done: 'Done', fail: 'Failed', blocked: 'Blocked', skipped: 'Skipped', running: 'Running', waiting: 'Waiting for you', pending: 'Not started' };
const reportsOf = (stepId: string) => (detail.value?.files ?? []).filter((f) => f.startsWith(`reports/${stepId}.`));
const FILE_INFO: Record<string, { label: string; text: string }> = {
  'final.md': { label: 'Final report', text: 'What was done, the checks and how to test' },
  'ticket.json': { label: 'Ticket', text: 'What was asked, with its comments' },
  'contract.json': { label: 'Contract', text: 'What must be true, and how it is checked' },
  'plan.md': { label: 'Plan', text: 'How forge meant to do it' },
  'progress.md': { label: 'Progress notes', text: 'What each step did, and the lessons' },
  'decisions.md': { label: 'Your decisions', text: 'Answers you gave during the run' },
};
const others = computed(() => (detail.value?.files ?? []).filter((f) => !f.startsWith('reports/') && f !== 'final.md')
  .sort((a, b) => (FILE_INFO[a] ? 0 : 1) - (FILE_INFO[b] ? 0 : 1)));
const hasFinal = computed(() => detail.value?.files.includes('final.md'));
const VERDICT: Record<string, { label: string; tone: string }> = { pass: { label: 'Passed', tone: 'ok' }, fail: { label: 'Found problems', tone: 'danger' }, blocked: { label: "Couldn't check", tone: 'warn' } };
const counts = computed(() => {
  const steps = detail.value?.run.steps ?? [];
  return { pass: steps.filter((s) => s.verdict === 'pass').length, fail: steps.filter((s) => s.verdict === 'fail').length, blocked: steps.filter((s) => s.verdict === 'blocked').length };
});
const REQ: Record<string, { label: string; tone: string }> = { pass: { label: 'Verified', tone: 'ok' }, fail: { label: 'Not met', tone: 'danger' }, blocked: { label: "Couldn't check", tone: 'warn' }, unverified: { label: 'Not checked', tone: '' } };
const reqLabel = (r: { results?: Record<string, { status: string }> }) => REQ[resultOf(r)] ?? REQ.unverified;
const resume = computed(() => `/forge:run ${detail.value?.run.ticket_ref ?? ''}`);
const finished = computed(() => ['finished', 'finished-with-issues', 'switched'].includes(detail.value?.run.status ?? ''));

async function copyResume() {
  await navigator.clipboard.writeText(resume.value);
  toast('Command copied: paste it in Claude Code');
}
async function archive(run: RunSummary, archived = !run.archived) {
  const { run: updated } = await api.archiveRun(run.dir, archived);
  runs.value = runs.value.map((r) => (r.dir === run.dir ? updated : r));
  if (detail.value?.run.dir === run.dir) detail.value = { ...detail.value, run: updated };
  toast(archived ? `${run.ticket_ref} archived: find it under Archived` : `${run.ticket_ref} is back in the list`);
}
async function remove(run: RunSummary) {
  const worktree = run.worktree ? ` Its checkout ${run.worktree} is left as it is.` : '';
  const running = finished.value ? '' : ' It is not finished: /forge:run would start this ticket over.';
  if (!(await ask(`Delete the run of ${run.ticket_ref}?`, `Its ticket copy, plan, reports and notes are deleted for good, and forge can no longer learn from it.${running}${worktree} Archive it instead to only hide it.`, { confirm: 'Delete', danger: true }))) return;
  await api.deleteRun(run.dir);
  runs.value = runs.value.filter((r) => r.dir !== run.dir);
  open(null);
  toast(`Run of ${run.ticket_ref} deleted`);
}

async function openFile(name: string) {
  if (!selected.value) return;
  const { content } = await api.runFile(selected.value, name);
  file.value = { name, html: await renderMarkdown(name.endsWith('.md') ? content : `~~~~${name.split('.').pop()}\n${content}\n~~~~`) };
}

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const resultOf = (r: { results?: Record<string, { status: string }> }) => {
  const statuses = Object.values(r.results ?? {}).map((x) => x.status);
  if (statuses.includes('fail')) return 'fail';
  if (statuses.length && statuses.every((x) => x === 'pass')) return 'pass';
  return statuses.length ? statuses[statuses.length - 1] : 'unverified';
};
</script>

<template>
  <AppLayout>
    <template v-if="!selected">
      <div class="head">
        <div>
          <h1>Runs</h1>
          <p class="sub">Every ticket forge worked on in this project. Start or resume one with <code>/forge:run &lt;ticket&gt;</code> in Claude Code.</p>
        </div>
        <span class="live"><span class="pulse" />Live</span>
      </div>
      <p v-if="failure" class="error">{{ failure }}</p>
      <div class="toolbar">
        <div class="filters">
          <button v-for="f in FILTERS" :key="f.id" :class="{ on: filter === f.id }" @click="filter = f.id">
            {{ f.label }}<span class="n">{{ shown.filter((r) => matches(f.id, r)).length }}</span>
          </button>
        </div>
        <label class="search"><Search :size="16" /><input v-model="query" placeholder="Search a ticket, title or workflow" /></label>
      </div>
      <div v-for="g in groups" :key="g.day" class="group">
        <h3 class="day">{{ g.day }}</h3>
        <div class="list">
          <button v-for="run in g.runs" :key="run.dir" class="item" @click="open(run.dir)">
            <span class="state-icon" :class="outcome(run).tone">
              <CircleCheck v-if="outcome(run).tone === 'ok'" :size="18" />
              <CircleX v-else-if="outcome(run).tone === 'danger'" :size="18" />
              <Pause v-else-if="run.status === 'waiting'" :size="18" />
              <LoaderCircle v-else-if="run.status === 'in-progress'" :size="18" class="spin" />
              <ShieldAlert v-else :size="18" />
            </span>
            <span class="main-col">
              <span class="name">
                <span class="ref">{{ run.ticket_ref }}</span>
                <strong>{{ run.title || (isMr(run) ? `Merge request ${run.ticket_ref}` : `Ticket ${run.ticket_ref}`) }}</strong>
              </span>
              <span class="sub-line">
                <span class="kind">{{ isMr(run) ? 'Merge request' : 'Ticket' }}</span>
                <span class="wf"><Workflow :size="13" />{{ run.workflow }}</span>
                <span class="outcome" :class="outcome(run).tone">{{ outcome(run).text }}</span>
              </span>
            </span>
            <span class="dots" :title="run.steps.map((st) => `${st.id}: ${STEP_LABEL[stepState(run, st)]}`).join('\n')">
              <span v-for="st in run.steps" :key="st.id" class="d" :class="stepState(run, st)" />
            </span>
            <span class="when">{{ time(run.updated_at) }}</span>
            <span class="row-act" :title="run.archived ? 'Bring back' : 'Archive'" role="button" @click.stop="archive(run)"><ArchiveRestore v-if="run.archived" :size="15" /><Archive v-else :size="15" /></span>
            <ChevronRight :size="16" class="muted" />
          </button>
        </div>
      </div>
      <div v-if="!listed.length" class="empty">
        <Inbox :size="28" />
        <strong>{{ filter === 'archived' && !query ? 'Nothing archived' : query || filter !== 'all' ? 'No run matches' : 'No run yet' }}</strong>
        <span class="muted">{{ query || filter !== 'all' ? 'Try another search or filter.' : 'Runs appear here as soon as you start /forge:run in this project.' }}</span>
      </div>
    </template>

    <template v-else>
      <div class="detail-top">
        <button class="back" @click="open(null)"><ArrowLeft :size="16" />All runs</button>
        <div v-if="detail" class="actions">
          <button v-if="!finished" class="btn sm" @click="copyResume"><Copy :size="14" />Copy resume command</button>
          <button class="btn sm" @click="archive(detail.run)"><ArchiveRestore v-if="detail.run.archived" :size="14" /><Archive v-else :size="14" />{{ detail.run.archived ? 'Unarchive' : 'Archive' }}</button>
          <button class="btn sm danger-ghost" @click="remove(detail.run)"><Trash2 :size="14" />Delete</button>
        </div>
      </div>
      <p v-if="failure" class="error">{{ failure }}</p>
      <div v-if="!detail" class="empty"><LoaderCircle :size="22" class="spin" /></div>
      <template v-else>
        <header class="hero">
          <div class="badges">
            <span class="status" :class="STATUS[detail.run.status].tone"><span class="dot" />{{ STATUS[detail.run.status].label }}</span>
            <span class="pill mono">{{ detail.run.ticket_ref }}</span>
            <span class="pill">{{ isMr(detail.run) ? 'Merge request' : 'Ticket' }}</span>
            <span v-if="detail.run.archived" class="pill"><Archive :size="12" />Archived</span>
          </div>
          <h1>{{ detail.run.title || `Ticket ${detail.run.ticket_ref}` }}</h1>
          <div class="facts">
            <span><Workflow :size="14" />{{ detail.run.workflow }}</span>
            <span><GitBranch :size="14" />{{ detail.run.base }}</span>
            <span :title="fmt(detail.run.created_at)"><Clock :size="14" />Started {{ ago(detail.run.created_at) }}, updated {{ ago(detail.run.updated_at) }}</span>
            <span v-if="detail.run.worktree" class="mono"><FolderGit2 :size="14" />{{ detail.run.worktree }}</span>
          </div>
          <div class="progress">
            <div class="bar">
              <span v-for="st in detail.run.steps" :key="st.id" class="bar-seg" :class="stepState(detail.run, st)" :title="`${st.id}: ${STEP_LABEL[stepState(detail.run, st)]}`" />
            </div>
            <div class="tally">
              <span><b>{{ progress(detail.run).done }}</b> of {{ progress(detail.run).total }} steps done</span>
              <span v-if="counts.pass" class="ok"><CircleCheck :size="14" />{{ counts.pass }} check{{ counts.pass > 1 ? 's' : '' }} passed</span>
              <span v-if="counts.fail" class="danger"><CircleX :size="14" />{{ counts.fail }} found problems</span>
              <span v-if="counts.blocked" class="warn"><ShieldAlert :size="14" />{{ counts.blocked }} couldn't check</span>
            </div>
          </div>
        </header>

        <div v-if="detail.run.awaiting" class="await">
          <Pause :size="18" />
          <div><strong>forge is waiting for you</strong><span>It needs your answer ({{ detail.run.awaiting.type }}). Reply in Claude Code, then <code>{{ resume }}</code> picks up where it stopped.</span></div>
        </div>

        <div class="columns">
          <div class="main">
            <section class="panel">
              <h2>Steps</h2>
              <ol class="timeline">
                <li v-for="(step, i) in detail.run.steps" :key="step.id" :class="stepState(detail.run, step)">
                  <span class="node">
                    <CircleCheck v-if="stepState(detail.run, step) === 'done'" :size="18" />
                    <CircleX v-else-if="stepState(detail.run, step) === 'fail'" :size="18" />
                    <ShieldAlert v-else-if="stepState(detail.run, step) === 'blocked'" :size="18" />
                    <SkipForward v-else-if="stepState(detail.run, step) === 'skipped'" :size="18" />
                    <LoaderCircle v-else-if="stepState(detail.run, step) === 'running'" :size="18" class="spin" />
                    <Pause v-else-if="stepState(detail.run, step) === 'waiting'" :size="18" />
                    <CircleDashed v-else :size="18" />
                  </span>
                  <div class="step">
                    <div class="line">
                      <span class="num">{{ i + 1 }}</span>
                      <strong>{{ step.id }}</strong>
                      <code>{{ step.skill }}</code>
                    </div>
                    <div class="meta">
                      <span v-if="step.verdict && VERDICT[step.verdict]" class="chip" :class="VERDICT[step.verdict].tone">{{ VERDICT[step.verdict].label }}</span>
                      <span v-else class="state">{{ STEP_LABEL[stepState(detail.run, step)] }}</span>
                      <span v-if="step.verdict_required" class="chip">Check</span>
                      <span v-if="step.runs > 1" class="chip"><RotateCcw :size="12" />{{ step.runs }} rounds</span>
                      <span v-if="step.model" class="chip">{{ step.model }}</span>
                      <span v-if="step.effort" class="chip">{{ step.effort }} effort</span>
                    </div>
                  </div>
                  <div v-if="reportsOf(step.id).length" class="reports">
                    <button v-for="r in reportsOf(step.id)" :key="r" class="btn sm" @click="openFile(r)"><FileText :size="14" />{{ reportsOf(step.id).length > 1 ? `Round ${r.replace(`reports/${step.id}.`, '').replace(/\.md$/, '')}` : 'Report' }}</button>
                  </div>
                </li>
              </ol>
            </section>

            <section v-if="detail.contract?.requirements?.length" class="panel">
              <h2>What must be true <span class="count">{{ detail.contract.requirements.filter((r) => resultOf(r) === 'pass').length }} of {{ detail.contract.requirements.length }} verified</span></h2>
              <ul class="reqs">
                <li v-for="r in detail.contract.requirements" :key="r.id">
                  <span class="rid">{{ r.id }}</span>
                  <p>{{ r.text }}</p>
                  <span class="chip" :class="reqLabel(r).tone">{{ reqLabel(r).label }}</span>
                </li>
              </ul>
            </section>
          </div>

          <aside class="side">
            <button v-if="hasFinal" class="final" @click="openFile('final.md')">
              <span class="final-icon"><BookOpen :size="20" /></span>
              <span><strong>Read the final report</strong><span>What was done, the checks and how to test it by hand</span></span>
              <ChevronRight :size="18" />
            </button>
            <section class="panel">
              <h2>Files</h2>
              <button v-for="f in others" :key="f" class="file" @click="openFile(f)">
                <FileText :size="16" />
                <span class="ftext"><strong>{{ FILE_INFO[f]?.label ?? f }}</strong><span>{{ FILE_INFO[f]?.text ?? '' }}</span></span>
                <ChevronRight :size="14" class="muted" />
              </button>
              <p v-if="!others.length" class="muted">Nothing written yet.</p>
            </section>
            <section v-if="learned" class="panel">
              <h2><span class="h-icon"><Brain :size="15" />What forge learns from it</span></h2>
              <p class="learn-state">
                <template v-if="learned.run?.read_at">Read by forge on {{ fmt(learned.run.read_at) }}.</template>
                <template v-else-if="learned.enabled">Not read yet: forge reads it after the next finished run.</template>
                <template v-else>Learning is off in this project's settings.</template>
              </p>
              <div v-if="lessonsHtml" class="lessons prose" v-html="lessonsHtml" />
              <ul v-if="learned.run?.failing.length" class="mini">
                <li v-for="(f, i) in learned.run.failing" :key="i"><span class="chip" :class="VERDICT[f.verdict]?.tone">{{ VERDICT[f.verdict]?.label ?? f.verdict }}</span>{{ f.step }}</li>
              </ul>
              <p v-if="learned.run?.questions" class="muted small">{{ learned.run.questions }} question{{ learned.run.questions > 1 ? 's' : '' }} you answered</p>
              <RouterLink v-for="r in learned.rules" :key="r.file" :to="{ path: '/learning', query: { rule: r.file } }" class="rule-link">{{ r.title }}</RouterLink>
              <p v-if="!lessonsHtml && !learned.run?.failing.length && !learned.run?.questions && !learned.rules.length" class="muted small">Nothing to learn here: no lesson, no failed check, no question.</p>
              <RouterLink to="/learning" class="all-learning">See everything forge learned<ChevronRight :size="14" /></RouterLink>
            </section>
          </aside>
        </div>
      </template>
    </template>

    <Drawer v-if="file" :title="file.name" :subtitle="detail?.run.ticket_ref" :width="720" @close="file = null">
      <template #icon><FileText :size="18" /></template>
      <div class="prose" v-html="file.html" />
    </Drawer>
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
h1 { font-size: 26px; font-weight: 700; }
.sub { margin: 4px 0 0; color: var(--muted); }
.live { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted); }
.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); animation: pulse 2s infinite; }
@keyframes pulse { 50% { opacity: .35; } }
.toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.filters { display: flex; gap: 4px; padding: 3px; border-radius: 8px; background: var(--surface-2); }
.filters button { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: 0; border-radius: 6px; background: none; cursor: pointer; color: var(--muted); font-weight: 500; }
.filters button.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow); }
.n { font-size: 11.5px; color: var(--muted); }
.search { display: flex; align-items: center; gap: 8px; width: 300px; height: 36px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); color: var(--muted); }
.search input { flex: 1; border: 0; outline: 0; background: none; }
.group { margin-bottom: 22px; }
.day { margin: 0 0 8px 2px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
.list { border: 1px solid var(--border); border-radius: 10px; background: var(--surface); overflow: hidden; }
.item { display: flex; align-items: center; gap: 14px; width: 100%; padding: 12px 16px; border: 0; border-bottom: 1px solid var(--border); background: none; text-align: left; cursor: pointer; }
.item:last-child { border-bottom: 0; }
.item:hover { background: var(--hover); }
.state-icon { display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 50%; background: var(--surface-2); color: var(--muted); }
.state-icon.ok { background: var(--ok-soft); color: var(--ok); }
.state-icon.danger { background: var(--danger-soft); color: var(--danger); }
.state-icon.warn { background: var(--warn-soft); color: var(--warn); }
.state-icon.primary { background: var(--primary-soft); color: var(--primary); }
.main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.name { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.name strong { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ref { flex: none; font-family: ui-monospace, monospace; font-size: 12.5px; color: var(--muted); }
.sub-line { display: flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--muted); }
.kind { padding: 1px 7px; border-radius: 4px; background: var(--surface-2); font-weight: 500; }
.wf { display: inline-flex; align-items: center; gap: 4px; font-family: ui-monospace, monospace; }
.outcome { font-weight: 600; }
.outcome::before { content: '·'; margin-right: 10px; color: var(--muted); font-weight: 400; }
.outcome.ok { color: var(--ok); } .outcome.danger { color: var(--danger); } .outcome.warn { color: var(--warn); } .outcome.primary { color: var(--primary); }
.dots { display: flex; gap: 4px; flex: none; }
.d { width: 10px; height: 10px; border-radius: 50%; background: var(--border); }
.d.done { background: var(--ok); } .d.fail { background: var(--danger); } .d.blocked { background: var(--warn); }
.d.running { background: var(--primary); } .d.waiting { background: #e5a00d; } .d.skipped { background: transparent; box-shadow: inset 0 0 0 1.5px var(--border-strong); }
.when { flex: 0 0 52px; text-align: right; font-size: 12.5px; color: var(--muted); }
.empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 56px 0; color: var(--muted); }
.empty strong { color: var(--text); }
.row-act { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; color: var(--muted); opacity: 0; }
.item:hover .row-act { opacity: 1; }
.row-act:hover { background: var(--surface-2); color: var(--text); }
.detail-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.actions { display: flex; gap: 8px; }
.danger-ghost { color: var(--danger); }
.danger-ghost:hover { background: var(--danger-soft); border-color: var(--danger); }
.back { display: inline-flex; align-items: center; gap: 6px; padding: 0; border: 0; background: none; color: var(--muted); cursor: pointer; font-weight: 500; }
.back:hover { color: var(--text); }
.hero { padding: 24px 26px 22px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.badges { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 12.5px; }
.pill { display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-weight: 600; font-size: 12px; }
.hero .status { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px; border-radius: 999px; background: var(--surface-2); font-weight: 600; font-size: 12px; }
.hero .status .dot { margin: 0; width: 7px; height: 7px; background: currentColor; }
.hero .status.ok { background: var(--ok-soft); color: var(--ok); } .hero .status.danger { background: var(--danger-soft); color: var(--danger); }
.hero .status.warn { background: var(--warn-soft); color: var(--warn); } .hero .status.primary { background: var(--primary-soft); color: var(--primary); }
.hero h1 { margin: 12px 0 10px; font-size: 24px; line-height: 1.3; letter-spacing: -.01em; }
.facts { display: flex; flex-wrap: wrap; gap: 8px 20px; color: var(--muted); font-size: 13px; }
.facts span { display: inline-flex; align-items: center; gap: 6px; }
.progress { margin-top: 20px; }
.bar { display: flex; gap: 4px; height: 8px; }
.bar-seg { flex: 1; border-radius: 4px; background: var(--border); }
.bar-seg.done { background: var(--ok); } .bar-seg.fail { background: var(--danger); } .bar-seg.blocked { background: var(--warn); }
.bar-seg.running { background: var(--primary); } .bar-seg.waiting { background: #e5a00d; } .bar-seg.skipped { background: transparent; box-shadow: inset 0 0 0 1.5px var(--border); }
.tally { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 10px; font-size: 13px; color: var(--muted); }
.tally span { display: inline-flex; align-items: center; gap: 5px; }
.tally b { color: var(--text); }
.tally .ok { color: var(--ok); } .tally .danger { color: var(--danger); } .tally .warn { color: var(--warn); }
.await { display: flex; gap: 12px; margin-top: 14px; padding: 14px 16px; border: 1px solid #f1d39a; border-radius: 10px; background: var(--warn-soft); color: var(--warn); }
.await div { display: flex; flex-direction: column; gap: 2px; }
.await span { color: var(--text); font-size: 13px; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; align-items: start; margin-top: 16px; }
.main, .side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.side { position: sticky; top: 16px; }
.panel { padding: 18px 20px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.panel h2 { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; font-size: 15px; }
.count { font-size: 12.5px; font-weight: 500; color: var(--muted); }
.h-icon { display: inline-flex; align-items: center; gap: 7px; }
.h-icon svg { color: var(--primary); }
.timeline { list-style: none; margin: 0; padding: 0; }
.timeline li { position: relative; display: flex; align-items: flex-start; gap: 14px; padding: 0 0 18px; }
.timeline li:last-child { padding-bottom: 0; }
.timeline li:not(:last-child)::before { content: ''; position: absolute; left: 15px; top: 32px; bottom: 2px; width: 2px; border-radius: 1px; background: var(--border); }
.timeline li.done:not(:last-child)::before { background: var(--ok-soft); }
.node { position: relative; display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 50%; background: var(--surface-2); color: var(--muted); }
.done .node { background: var(--ok-soft); color: var(--ok); } .fail .node { background: var(--danger-soft); color: var(--danger); }
.blocked .node { background: var(--warn-soft); color: var(--warn); } .running .node { background: var(--primary-soft); color: var(--primary); }
.waiting .node { background: var(--warn-soft); color: #c98a00; }
.skipped { opacity: .5; }
.step { flex: 1; min-width: 0; padding-top: 5px; }
.line { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.num { font-size: 12px; font-weight: 600; color: var(--muted); }
.line strong { font-size: 14.5px; }
.line code { font-size: 12px; color: var(--muted); }
.meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.state { font-size: 12.5px; color: var(--muted); }
.chip { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.chip.ok { background: var(--ok-soft); color: var(--ok); } .chip.danger { background: var(--danger-soft); color: var(--danger); } .chip.warn { background: var(--warn-soft); color: var(--warn); }
.reports { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; padding-top: 2px; }
.reqs { list-style: none; margin: 0; padding: 0; }
.reqs li { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: start; gap: 12px; padding: 12px 0; border-top: 1px solid var(--border); }
.reqs li:first-child { border-top: 0; padding-top: 2px; }
.rid { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; color: var(--muted); padding-top: 2px; }
.reqs p { margin: 0; font-size: 13.5px; line-height: 1.6; overflow-wrap: anywhere; }
.final { display: flex; align-items: center; gap: 12px; width: 100%; padding: 16px; border: 1px solid var(--primary); border-radius: 12px; background: var(--primary-soft); color: var(--text); cursor: pointer; text-align: left; }
.final:hover { box-shadow: var(--shadow); }
.final > span:nth-child(2) { flex: 1; display: flex; flex-direction: column; gap: 2px; }
.final > span:nth-child(2) span { font-size: 12.5px; color: var(--muted); }
.final-icon { display: grid; place-items: center; flex: 0 0 40px; height: 40px; border-radius: 10px; background: var(--primary); color: #fff; }
.file { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; color: var(--muted); }
.file:hover { background: var(--hover); }
.ftext { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.ftext strong { color: var(--text); font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.ftext span { font-size: 12px; }
.learn-state { margin: 0 0 10px; font-size: 13px; color: var(--muted); }
.lessons { font-size: 13px; margin-bottom: 10px; }
.mini { list-style: none; margin: 0 0 10px; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.mini li { display: flex; align-items: center; gap: 8px; }
.small { font-size: 12.5px; margin: 0 0 8px; }
.rule-link { display: block; padding: 6px 0; font-size: 13px; font-weight: 600; color: var(--primary); }
.all-learning { display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 13px; font-weight: 600; color: var(--primary); }
.spin { animation: spin 1.2s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
