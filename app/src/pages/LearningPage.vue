<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowRight, BookOpen, Bot, Brain, PenLine, Pencil, Plus, Trash2, ChevronDown, ChevronRight, CircleCheck, CircleDashed, Copy, GraduationCap, Lightbulb, MessageCircleQuestion, Repeat, ShieldAlert, Sparkles } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import Drawer from '../components/Drawer.vue';
import RuleEditor from '../components/RuleEditor.vue';
import { ask } from '../lib/confirm';
import { api } from '../lib/api';
import { frontMatter, renderMarkdown } from '../lib/markdown';
import { toast } from '../lib/toast';
import type { LearnedRule, Learning, LearningRun } from '../lib/types';

const route = useRoute();
const router = useRouter();
const data = ref<Learning | null>(null);
const failure = ref('');
const lessons = ref<Record<string, string>>({});
const reading = ref<{ rule: LearnedRule; html: string } | null>(null);
const tab = ref<'all' | 'lessons' | 'unread'>('all');
const showHistory = ref(false);
const editing = ref<{ rule?: LearnedRule; seed?: { kind: 'mistake' | 'default'; evidence: string[]; about: string } } | null>(null);

onMounted(async () => {
  try {
    data.value = await api.learning();
    for (const r of data.value.runs) if (r.lessons) lessons.value[r.dir] = await renderMarkdown(r.lessons);
  } catch (err) {
    failure.value = (err as Error).message;
  }
});

const ENFORCED: Record<string, string> = { text: 'Written rule', architecture: 'Architecture', types: 'Types', hook: 'Hook' };
const enforcedLabel = (e: string | null) => (!e ? 'Written rule' : ENFORCED[e] ?? (e.startsWith('lint:') ? `Lint rule ${e.slice(5)}` : e.startsWith('ci:') ? 'CI check' : e.startsWith('test:') ? 'Test' : e));
const teaches = (r: LearningRun) => !!(r.lessons || r.failing.length || r.questions || r.decisions);
const stats = computed(() => {
  const runs = data.value?.runs ?? [];
  return { rules: data.value?.rules.length ?? 0, read: runs.filter((r) => r.read_at).length, unread: runs.filter((r) => !r.read_at).length, lessons: runs.filter((r) => r.lessons).length };
});
const timeline = computed(() => (data.value?.runs ?? []).filter((r) => (tab.value === 'lessons' ? teaches(r) : tab.value === 'unread' ? !r.read_at : true)));
const rulesFrom = (dir: string) => (data.value?.rules ?? []).filter((r) => r.evidence.includes(dir));
const fmt = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const VERDICT: Record<string, { label: string; tone: string }> = { fail: { label: 'Found problems', tone: 'danger' }, blocked: { label: "Couldn't check", tone: 'warn' } };

// forge:correct only turns something into a rule when it shows up in two tickets or more.
const THRESHOLD = 2;
interface Pattern { key: string; icon: 'check' | 'question' | 'lesson'; title: string; text: string; tickets: { ticket: string; dir: string }[]; times: number }
const patterns = computed<Pattern[]>(() => {
  const runs = data.value?.runs ?? [];
  const groups = new Map<string, Pattern>();
  const add = (key: string, base: Omit<Pattern, 'tickets' | 'times' | 'key'>, r: LearningRun) => {
    const g = groups.get(key) ?? { key, ...base, tickets: [], times: 0 };
    g.times += 1;
    if (!g.tickets.some((t) => t.ticket === r.ticket)) g.tickets.push({ ticket: r.ticket, dir: r.dir });
    groups.set(key, g);
  };
  for (const r of runs) {
    for (const f of r.failing) {
      add(`${f.step}:${f.verdict}`, f.verdict === 'fail'
        ? { icon: 'check', title: `${f.step} found problems`, text: `The ${f.step} check (${f.skill}) failed. forge reads its reports to see whether it is the same mistake each time.` }
        : { icon: 'check', title: `${f.step} couldn't check`, text: `The ${f.step} check (${f.skill}) could not test something: often the same missing setup, data or access.` }, r);
    }
    if (r.questions || r.decisions) add('questions', { icon: 'question', title: 'Questions you answered', text: 'If you answer a question the same way twice, forge makes it the default and stops asking.' }, r);
    if (r.lessons) add('lessons', { icon: 'lesson', title: 'Lessons written during a run', text: 'A step wrote down something it had to find out. Written twice, it becomes a rule.' }, r);
  }
  return [...groups.values()].sort((a, b) => b.tickets.length - a.tickets.length || b.times - a.times);
});
const ripe = computed(() => patterns.value.filter((p) => p.tickets.length >= THRESHOLD));
const summary = computed(() => {
  const rules = data.value?.rules.length ?? 0;
  const unread = stats.value.unread;
  if (!data.value?.enabled) return { tone: 'off', title: 'Learning is off in this project', text: 'Turn it back on in Settings, or run /forge:correct yourself when you want forge to learn from its runs.' };
  if (!rules && unread) return { tone: 'todo', title: 'forge has not learned anything yet', text: `${unread} run${unread > 1 ? 's are' : ' is'} waiting to be read${ripe.value.length ? `, and ${ripe.value.length} thing${ripe.value.length > 1 ? 's come' : ' comes'} back in several tickets: they can become rules` : ''}. forge reads them on its own when a run finishes, or now with the command below.` };
  if (unread) return { tone: 'todo', title: `forge follows ${rules} rule${rules > 1 ? 's' : ''} it learned`, text: `${unread} run${unread > 1 ? 's are' : ' is'} not read yet: they may teach it more.` };
  if (rules) return { tone: 'ok', title: `forge follows ${rules} rule${rules > 1 ? 's' : ''} it learned`, text: 'Every run has been read. New rules appear here when a mistake or a question comes back.' };
  return { tone: 'ok', title: 'Nothing to learn yet', text: 'No mistake or question came back in two tickets: nothing worth a rule.' };
});
async function askForge(p: Pattern) {
  const dirs = p.tickets.map((t) => `${data.value!.runs_dir}/${t.dir}`).join(' ');
  await navigator.clipboard.writeText(`/forge:correct ${dirs} look at: ${p.title}`);
  toast('Command copied: paste it in Claude Code. forge reads the reports and writes the rule if the problem really is the same.');
}
function writeMyself(p: Pattern) {
  editing.value = { seed: { kind: p.icon === 'question' ? 'default' : 'mistake', evidence: p.tickets.map((t) => t.dir), about: p.title } };
}
async function onSaved(learning: Learning, file: string) {
  data.value = learning;
  editing.value = null;
  reading.value = null;
  router.replace({ query: file ? { rule: file } : {} });
}
async function removeRule(rule: LearnedRule) {
  if (!(await ask('Delete this rule?', `"${rule.title}" is deleted and the next runs no longer follow it. forge may write it again if the same problem keeps coming back.`, { confirm: 'Delete', danger: true }))) return;
  await onSaved(await api.deleteRule(rule.file), '');
  toast('Rule deleted');
}

async function copyCommand() {
  await navigator.clipboard.writeText('/forge:correct auto');
  toast('Command copied: paste it in Claude Code');
}

async function readRule(rule: LearnedRule) {
  reading.value = { rule, html: await renderMarkdown(frontMatter(rule.text).body) };
}
watch([() => route.query.rule, data], () => {
  const rule = data.value?.rules.find((r) => r.file === route.query.rule);
  if (rule) readRule(rule);
});
function closeRule() {
  reading.value = null;
  if (route.query.rule) router.replace({ query: {} });
}
</script>

<template>
  <AppLayout>
    <div class="head">
      <div>
        <h1>Learning</h1>
        <p class="sub">What forge learned from your runs: the rules it wrote for this project, and what each run left to learn from. It turns the same mistake or question coming back into a rule with <code>/forge:correct</code>.</p>
      </div>
      <span v-if="data" class="pill" :class="data.enabled ? 'ok' : ''"><Brain :size="14" />{{ data.enabled ? 'Learns after each run' : 'Learning is off' }}</span>
    </div>
    <p v-if="failure" class="error">{{ failure }}</p>

    <template v-if="data">
      <section class="hero" :class="summary.tone">
        <span class="hero-icon"><Brain :size="22" /></span>
        <div class="hero-text">
          <strong>{{ summary.title }}</strong>
          <p>{{ summary.text }}</p>
          <button v-if="stats.unread && data.enabled" class="btn sm" @click="copyCommand"><Copy :size="14" />Copy <code>/forge:correct auto</code></button>
        </div>
      </section>

      <ol class="how">
        <li><span class="n">1</span><div><strong>A run leaves traces</strong><span>Checks that fail, questions you answer, lessons a step writes down.</span></div></li>
        <ArrowRight :size="16" class="arrow" />
        <li><span class="n">2</span><div><strong>forge looks for what comes back</strong><span>Only something seen in {{ THRESHOLD }} tickets or more counts: once can be bad luck.</span></div></li>
        <ArrowRight :size="16" class="arrow" />
        <li><span class="n">3</span><div><strong>It writes a rule</strong><span>Every next run follows it, so the mistake or question stops coming back.</span></div></li>
      </ol>

      <section class="block">
        <div class="block-head">
          <h2>Rules forge follows <span class="muted">{{ data.rules_dir }}</span></h2>
          <button class="btn sm" @click="editing = { seed: { kind: 'mistake', evidence: [], about: 'written by you' } }"><Plus :size="14" />New rule</button>
        </div>
        <div v-if="data.rules.length" class="rules">
          <button v-for="r in data.rules" :key="r.file" class="rule" @click="router.replace({ query: { rule: r.file } })">
            <span class="rule-icon"><Sparkles :size="16" /></span>
            <span class="rule-text">
              <strong>{{ r.title }}</strong>
              <span class="rule-meta">
                <span class="chip">{{ enforcedLabel(r.enforced_by) }}</span>
                <span v-if="r.source">{{ r.source }}</span>
                <span>· {{ fmt(r.updated) }}</span>
                <span v-if="r.evidence.length">· from {{ r.evidence.length }} run{{ r.evidence.length > 1 ? 's' : '' }}</span>
              </span>
            </span>
            <span class="row-acts">
              <span role="button" title="Edit" @click.stop="editing = { rule: r }"><Pencil :size="15" /></span>
              <span role="button" title="Delete" class="del" @click.stop="removeRule(r)"><Trash2 :size="15" /></span>
            </span>
            <ChevronRight :size="16" class="muted" />
          </button>
        </div>
        <div v-else class="empty-card">
          <GraduationCap :size="24" />
          <strong>No rule yet</strong>
          <span>Rules appear here once forge has read your runs and found something that comes back.</span>
        </div>
      </section>

      <section class="block">
        <h2>What keeps coming back <span class="muted">across {{ data.runs.length }} runs</span></h2>
        <p class="lead">What could become a rule. Seen in {{ THRESHOLD }} tickets or more, forge looks at it closely the next time it reads the runs.</p>
        <div v-if="patterns.length" class="patterns">
          <div v-for="p in patterns" :key="p.key" class="pattern" :class="{ ripe: p.tickets.length >= THRESHOLD }">
            <span class="p-icon" :class="p.icon">
              <ShieldAlert v-if="p.icon === 'check'" :size="17" /><MessageCircleQuestion v-else-if="p.icon === 'question'" :size="17" /><Lightbulb v-else :size="17" />
            </span>
            <div class="p-body">
              <div class="p-head">
                <strong>{{ p.title }}</strong>
                <span class="p-count"><Repeat :size="13" />{{ p.tickets.length }} ticket{{ p.tickets.length > 1 ? 's' : '' }}<template v-if="p.times > p.tickets.length">, {{ p.times }} times</template></span>
              </div>
              <p>{{ p.text }}</p>
              <div class="tickets">
                <RouterLink v-for="t in p.tickets" :key="t.dir" :to="{ path: '/runs', query: { run: t.dir } }" class="ticket mono">{{ t.ticket }}</RouterLink>
              </div>
            </div>
            <div class="p-side">
              <span class="verdict" :class="{ ripe: p.tickets.length >= THRESHOLD }">{{ p.tickets.length >= THRESHOLD ? 'Can become a rule' : 'Only once so far' }}</span>
              <div class="p-actions">
                <button class="btn sm" :class="{ primary: p.tickets.length >= THRESHOLD }" title="Copies a command for Claude Code: forge reads these reports and writes the rule if it is the same problem" @click="askForge(p)"><Bot :size="14" />Ask forge</button>
                <button class="btn sm" @click="writeMyself(p)"><PenLine :size="14" />Write it myself</button>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="empty-card">
          <CircleCheck :size="24" />
          <strong>Nothing comes back</strong>
          <span>No failed check, question or lesson in your runs.</span>
        </div>
      </section>

      <section class="block">
        <button class="toggle" @click="showHistory = !showHistory">
          <ChevronDown :size="16" :class="{ turned: !showHistory }" />Run by run
          <span class="muted">{{ stats.read }} read by forge, {{ stats.unread }} not read yet</span>
        </button>
        <div v-if="showHistory" class="block-head">
          <span />
          <div class="filters">
            <button :class="{ on: tab === 'all' }" @click="tab = 'all'">All runs</button>
            <button :class="{ on: tab === 'lessons' }" @click="tab = 'lessons'">With something to learn</button>
            <button :class="{ on: tab === 'unread' }" @click="tab = 'unread'">Not read yet</button>
          </div>
        </div>
        <ol v-if="showHistory" class="timeline">
          <li v-for="r in timeline" :key="r.dir" :class="{ quiet: !teaches(r) }">
            <span class="node" :class="r.read_at ? 'read' : ''"><CircleCheck v-if="r.read_at" :size="16" /><CircleDashed v-else :size="16" /></span>
            <div class="card">
              <div class="card-head">
                <RouterLink :to="{ path: '/runs', query: { run: r.dir } }" class="run"><span class="mono">{{ r.ticket }}</span> {{ r.workflow }}</RouterLink>
                <span class="muted">{{ fmt(r.updated) }}</span>
                <span class="read-state" :class="r.read_at ? 'ok' : ''">{{ r.read_at ? `Read by forge on ${fmt(r.read_at)}` : 'Not read yet' }}</span>
              </div>
              <div v-if="lessons[r.dir]" class="lesson">
                <span class="label"><Lightbulb :size="14" />Lessons written during the run</span>
                <div class="prose" v-html="lessons[r.dir]" />
              </div>
              <div v-if="r.failing.length || r.questions || r.decisions" class="signals">
                <span v-for="(f, i) in r.failing" :key="i" class="signal"><ShieldAlert :size="14" /><b>{{ f.step }}</b><span class="chip" :class="VERDICT[f.verdict]?.tone">{{ VERDICT[f.verdict]?.label ?? f.verdict }}</span></span>
                <span v-if="r.questions" class="signal"><MessageCircleQuestion :size="14" />{{ r.questions }} question{{ r.questions > 1 ? 's' : '' }} you answered</span>
                <span v-if="r.decisions" class="signal"><BookOpen :size="14" />Decisions you wrote down</span>
              </div>
              <div v-if="rulesFrom(r.dir).length" class="became">
                <span class="label"><Sparkles :size="14" />Became a rule</span>
                <button v-for="rule in rulesFrom(r.dir)" :key="rule.file" class="link" @click="router.replace({ query: { rule: rule.file } })">{{ rule.title }}</button>
              </div>
              <p v-if="!teaches(r)" class="muted nothing">Nothing to learn: every check passed and no question was asked.</p>
            </div>
          </li>
        </ol>
        <p v-if="showHistory && !timeline.length" class="muted">No run here.</p>
      </section>
    </template>

    <Drawer v-if="reading" :title="reading.rule.title" :subtitle="`${enforcedLabel(reading.rule.enforced_by)} · ${reading.rule.file}`" :width="760" @close="closeRule">
      <template #icon><Sparkles :size="18" /></template>
      <div v-if="reading.rule.evidence.length" class="evidence">
        <span>Learned from</span>
        <RouterLink v-for="e in reading.rule.evidence" :key="e" :to="{ path: '/runs', query: { run: e } }" class="pill mono">{{ e }}</RouterLink>
      </div>
      <div class="prose" v-html="reading.html" />
      <template #footer>
        <button class="btn ghost del-btn" @click="removeRule(reading.rule)"><Trash2 :size="15" />Delete</button>
        <span class="grow" />
        <button class="btn primary" @click="editing = { rule: reading.rule }"><Pencil :size="15" />Edit</button>
      </template>
    </Drawer>
    <RuleEditor v-if="editing" :rule="editing.rule" :seed="editing.seed" @close="editing = null" @saved="onSaved" />
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
h1 { font-size: 26px; font-weight: 700; }
.sub { margin: 4px 0 0; max-width: 720px; color: var(--muted); line-height: 1.55; }
.pill { display: inline-flex; align-items: center; gap: 6px; flex: none; height: 28px; padding: 0 11px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-size: 12.5px; font-weight: 600; }
.pill.ok { background: var(--ok-soft); color: var(--ok); }
.hero { display: flex; gap: 16px; padding: 20px 22px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); margin-bottom: 14px; }
.hero.todo { border-color: #f1d39a; background: var(--warn-soft); }
.hero.ok { border-color: var(--ok); background: var(--ok-soft); }
.hero-icon { display: grid; place-items: center; flex: 0 0 44px; height: 44px; border-radius: 12px; background: var(--surface); color: var(--primary); }
.hero-text { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.hero-text strong { font-size: 17px; }
.hero-text p { margin: 0; max-width: 760px; line-height: 1.55; color: var(--text); }
.hero-text .btn { margin-top: 6px; background: var(--surface); }
.hero-text code { font-size: 12px; }
.how { display: flex; align-items: center; gap: 10px; list-style: none; margin: 0 0 32px; padding: 0; }
.how li { flex: 1; display: flex; gap: 10px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.how .n { display: grid; place-items: center; flex: 0 0 24px; height: 24px; border-radius: 50%; background: var(--primary-soft); color: var(--primary); font-size: 12px; font-weight: 700; }
.how div { display: flex; flex-direction: column; gap: 2px; }
.how strong { font-size: 13.5px; }
.how div span { font-size: 12.5px; color: var(--muted); line-height: 1.45; }
.arrow { flex: none; color: var(--muted); }
.lead { margin: -4px 0 12px; font-size: 13px; color: var(--muted); }
.patterns { display: flex; flex-direction: column; gap: 10px; }
.pattern { display: flex; align-items: flex-start; gap: 14px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.pattern.ripe { border-color: var(--primary); }
.p-icon { display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 9px; background: var(--surface-2); color: var(--muted); }
.p-icon.check { background: var(--danger-soft); color: var(--danger); }
.p-icon.question { background: var(--primary-soft); color: var(--primary); }
.p-icon.lesson { background: var(--warn-soft); color: var(--warn); }
.p-body { flex: 1; min-width: 0; }
.p-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; }
.p-head strong { font-size: 14.5px; }
.p-count { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
.p-body p { margin: 4px 0 8px; font-size: 13px; color: var(--muted); line-height: 1.5; }
.tickets { display: flex; flex-wrap: wrap; gap: 6px; }
.ticket { padding: 2px 8px; border-radius: 6px; background: var(--surface-2); font-size: 12px; color: var(--text); }
.ticket:hover { color: var(--primary); }
.p-side { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; flex: none; }
.p-actions { display: flex; gap: 6px; }
.row-acts { display: flex; gap: 2px; opacity: 0; }
.rule:hover .row-acts { opacity: 1; }
.row-acts span { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 6px; color: var(--muted); }
.row-acts span:hover { background: var(--surface-2); color: var(--text); }
.row-acts .del:hover, .del-btn { color: var(--danger); }
.grow { flex: 1; }
.verdict { flex: none; padding: 4px 10px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-size: 12px; font-weight: 600; }
.verdict.ripe { background: var(--primary-soft); color: var(--primary); }
.toggle { display: flex; align-items: center; gap: 8px; width: 100%; padding: 10px 0; border: 0; border-top: 1px solid var(--border); background: none; cursor: pointer; font-size: 15px; font-weight: 700; color: var(--text); }
.toggle .muted { font-size: 12.5px; font-weight: 500; }
.toggle svg { transition: transform .15s; }
.toggle svg.turned { transform: rotate(-90deg); }
.block { margin-bottom: 32px; }
.block h2 { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; font-size: 16px; }
.block h2 .muted { font-size: 12.5px; font-weight: 500; font-family: ui-monospace, monospace; }
.block-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.block-head h2 { margin: 0; }
.filters { display: flex; gap: 4px; padding: 3px; border-radius: 8px; background: var(--surface-2); }
.filters button { height: 30px; padding: 0 12px; border: 0; border-radius: 6px; background: none; cursor: pointer; color: var(--muted); font-weight: 500; }
.filters button.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow); }
.rules { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; }
.rule { display: flex; align-items: center; gap: 14px; width: 100%; padding: 14px 16px; border: 0; border-bottom: 1px solid var(--border); background: none; cursor: pointer; text-align: left; }
.rule:last-child { border-bottom: 0; }
.rule:hover { background: var(--hover); }
.rule-icon { display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 9px; background: var(--primary-soft); color: var(--primary); }
.rule-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.rule-text strong { font-weight: 600; }
.rule-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12.5px; color: var(--muted); }
.chip { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-size: 11.5px; font-weight: 600; }
.chip.danger { background: var(--danger-soft); color: var(--danger); } .chip.warn { background: var(--warn-soft); color: var(--warn); }
.empty-card { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 32px 24px; border: 1px dashed var(--border-strong); border-radius: 12px; color: var(--muted); text-align: center; }
.empty-card strong { color: var(--text); }
.empty-card span { max-width: 520px; font-size: 13px; line-height: 1.55; }
.timeline { list-style: none; margin: 0; padding: 0; }
.timeline li { position: relative; display: flex; gap: 14px; padding-bottom: 14px; }
.timeline li:not(:last-child)::before { content: ''; position: absolute; left: 13px; top: 30px; bottom: 0; width: 2px; background: var(--border); }
.node { display: grid; place-items: center; flex: 0 0 28px; height: 28px; margin-top: 10px; border-radius: 50%; background: var(--surface-2); color: var(--muted); }
.node.read { background: var(--ok-soft); color: var(--ok); }
.card { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.quiet .card { padding: 10px 16px; background: none; }
.card-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; font-size: 13px; }
.run { font-weight: 600; color: var(--text); }
.run:hover { color: var(--primary); }
.run .mono { color: var(--muted); margin-right: 4px; }
.read-state { margin-left: auto; font-size: 12px; color: var(--muted); }
.read-state.ok { color: var(--ok); }
.label { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 4px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.lesson .prose { font-size: 13.5px; }
.signals { display: flex; flex-wrap: wrap; gap: 8px; }
.signal { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; background: var(--surface-2); font-size: 12.5px; color: var(--muted); }
.signal b { color: var(--text); font-weight: 600; }
.became { display: flex; flex-direction: column; align-items: flex-start; }
.link { padding: 2px 0; border: 0; background: none; color: var(--primary); font-weight: 600; cursor: pointer; }
.nothing { margin: 0; font-size: 13px; }
.evidence { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; font-size: 13px; color: var(--muted); }
</style>
