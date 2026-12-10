// What forge learns from its own runs. Runs leave traces of what keeps coming back: the questions
// the user answers again and again (questions + decisions.md), the checks that fail the same way
// (failing reports) and the lessons a step wrote (progress.md). This module gathers them; grouping
// them into rules is the work of forge:correct, which writes .forge/rules/.
//
// learned.json, in the runs folder (ignored by git like the runs), remembers which runs were already
// read, and when, so a finished run triggers one learning pass, not one per resume.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { findProjectRoot, loadConfig } from './config.mjs';

const WINDOW_DAYS = 90;
const MAX_TEXT = 4000;

// The checkout that owns the runs: from a worktree, git's common directory leads back to it.
export function learningRoot(cwd = process.cwd()) {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const main = findProjectRoot(dirname(common));
    if (main && common === join(main, '.git')) return main;
  } catch {
    // Not a git repository: the project is wherever .forge/config.json is.
  }
  return findProjectRoot(cwd);
}

const runsBase = (root) => resolve(root, loadConfig(root).paths?.runs || '.forge/runs');
const ledgerPath = (root) => join(runsBase(root), 'learned.json');

function readLedger(root) {
  try {
    return JSON.parse(readFileSync(ledgerPath(root), 'utf8'));
  } catch {
    return { mined: {} };
  }
}

function runDirs(root) {
  const base = runsBase(root);
  if (!existsSync(base)) return [];
  const dirs = [];
  for (const ticket of readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const wf of readdirSync(join(base, ticket.name), { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const dir = join(base, ticket.name, wf.name);
      if (existsSync(join(dir, 'state.json'))) dirs.push({ dir, rel: relative(root, dir), updated: statSync(join(dir, 'state.json')).mtime.toISOString() });
    }
  }
  return dirs;
}

// Runs changed since they were last read. Only those trigger a pass, but the pass reads every recent
// run: a question asked once long ago and once today is a pattern.
export function pendingRuns(root) {
  const { mined } = readLedger(root);
  return runDirs(root).filter((r) => !mined[r.rel] || mined[r.rel] < r.updated).map((r) => r.rel);
}

export function learningEnabled(root) {
  return loadConfig(root).learn?.auto !== false;
}

const readAll = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
const read = (file) => readAll(file)?.slice(0, MAX_TEXT) ?? null;

// The lessons section is looked for in the whole progress.md: it is usually written last.
function lessons(progress) {
  const match = progress?.match(/^#+\s*Lessons\b[^\n]*\n([\s\S]*?)(?=^#+\s|$(?![\s\S]))/im);
  return match?.[1].trim().slice(0, MAX_TEXT) || null;
}

function traces(root, { dir, rel }) {
  const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const answered = existsSync(join(dir, 'answered')) ? readdirSync(join(dir, 'answered')).sort().map((f) => read(join(dir, 'answered', f))) : [];
  const failing = [];
  for (const step of state.steps || []) {
    for (const h of step.history || []) {
      if (h.report && (h.verdict === 'fail' || h.verdict === 'blocked')) failing.push({ step: step.id, skill: step.skill, verdict: h.verdict, report: relative(root, resolve(dir, h.report)) });
    }
  }
  return {
    run: rel,
    ticket: state.ticket_id,
    workflow: state.workflow_id || state.workflow_name,
    created_at: state.created_at,
    questions: answered.filter(Boolean),
    decisions: read(join(dir, 'decisions.md')),
    failing_reports: failing,
    lessons: lessons(readAll(join(dir, 'progress.md'))),
  };
}

const rulesDirOf = (root) => resolve(root, loadConfig(root).paths?.rules || '.forge/rules');

function readRules(root) {
  const dir = rulesDirOf(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const text = readFileSync(join(dir, f), 'utf8');
    const field = (key) => text.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1].replace(/\s+#.*$/, '').trim() || null;
    return {
      file: relative(root, join(dir, f)),
      title: text.match(/^#\s+(.+)$/m)?.[1] || f,
      source: field('source'),
      enforced_by: field('enforced_by'),
      evidence: (field('evidence') || '').split(',').map((e) => e.trim()).filter(Boolean),
      updated: statSync(join(dir, f)).mtime.toISOString(),
      text,
    };
  });
}

export function collect(root) {
  const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
  const pending = pendingRuns(root);
  return {
    project_root: root,
    rules_dir: rulesDirOf(root),
    pending,
    runs: runDirs(root).filter((r) => r.updated >= since || pending.includes(r.rel)).map((r) => traces(root, r)).filter((t) => t.questions.length || t.decisions || t.failing_reports.length || t.lessons),
    rules: readRules(root).map(({ file, title, source }) => ({ file, title, source })),
  };
}

const RULE_ID = /^[a-z][a-z0-9-]{1,60}$/;
// A rule the user writes in the app: one sentence as its title and a markdown body (Why, Bad/Good
// or When/Default, as in templates/rule.md). `evidence` are run folders relative to the runs folder.
export function writeRule(root, { id, title, body, evidence = [] }) {
  if (!RULE_ID.test(id || '')) throw new Error('the rule id must be lowercase words joined by dashes');
  if (!title?.trim()) throw new Error('write the rule in one sentence');
  const file = join(rulesDirOf(root), `${id}.md`);
  if (existsSync(file)) throw new Error(`a rule named "${id}" already exists`);
  const runs = evidence.map((e) => relative(root, join(runsBase(root), e))).join(', ');
  const head = ['---', `id: ${id}`, 'enforced_by: text', `source: written in the app on ${new Date().toISOString().slice(0, 10)}`, `evidence: ${runs}`, '---', ''];
  mkdirSync(rulesDirOf(root), { recursive: true });
  writeFileSync(file, [...head, `# ${title.trim().replace(/\n/g, ' ')}`, '', (body || '').trim(), ''].join('\n'));
  return relative(root, file);
}

function rulePath(root, file) {
  const path = resolve(root, file || '');
  if (!path.startsWith(rulesDirOf(root) + '/') || !path.endsWith('.md') || !existsSync(path)) throw new Error('no such rule');
  return path;
}

export const deleteRule = (root, file) => rmSync(rulePath(root, file));

export function editRule(root, file, text) {
  if (!/^#\s+\S/m.test(text || '')) throw new Error('a rule needs its sentence as a "# " heading');
  writeFileSync(rulePath(root, file), text.endsWith('\n') ? text : `${text}\n`);
}

// What the app shows of learning: the rules forge wrote and, per run, what it left to learn from
// and whether forge:correct has read it yet.
export function history(root) {
  const { mined } = readLedger(root);
  const base = runsBase(root);
  return {
    enabled: learningEnabled(root),
    rules_dir: relative(root, rulesDirOf(root)),
    runs_dir: relative(root, base),
    rules: readRules(root).map((r) => ({ ...r, evidence: r.evidence.map((e) => relative(base, resolve(root, e))) })),
    runs: runDirs(root).map((r) => {
      const t = traces(root, r);
      return {
        dir: relative(base, r.dir),
        ticket: t.ticket,
        workflow: t.workflow,
        created_at: t.created_at,
        updated: r.updated,
        read_at: mined[r.rel] || null,
        lessons: t.lessons,
        failing: t.failing_reports.map(({ step, skill, verdict }) => ({ step, skill, verdict })),
        questions: t.questions.length,
        decisions: !!t.decisions,
      };
    }).sort((a, b) => b.updated.localeCompare(a.updated)),
  };
}

export function markMined(root, runs) {
  const ledger = readLedger(root);
  const at = new Date().toISOString();
  for (const run of runs) ledger.mined[run] = at;
  writeFileSync(ledgerPath(root), JSON.stringify(ledger, null, 2) + '\n');
  return runs.length;
}
