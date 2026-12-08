// What forge learns from its own runs. Runs leave traces of what keeps coming back: the questions
// the user answers again and again (questions + decisions.md), the checks that fail the same way
// (failing reports) and the lessons a step wrote (progress.md). This module gathers them; grouping
// them into rules is the work of forge:correct, which writes .forge/rules/.
//
// learned.json, in the runs folder (ignored by git like the runs), remembers which runs were already
// read, and when, so a finished run triggers one learning pass, not one per resume.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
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

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8').slice(0, MAX_TEXT) : null);

function lessons(progress) {
  const match = progress?.match(/^#+\s*Lessons\b[^\n]*\n([\s\S]*?)(?=^#+\s|$(?![\s\S]))/im);
  return match?.[1].trim() || null;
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
    lessons: lessons(read(join(dir, 'progress.md'))),
  };
}

export function collect(root) {
  const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
  const pending = pendingRuns(root);
  const rulesDir = resolve(root, loadConfig(root).paths?.rules || '.forge/rules');
  const rules = existsSync(rulesDir)
    ? readdirSync(rulesDir).filter((f) => f.endsWith('.md')).map((f) => {
        const text = readFileSync(join(rulesDir, f), 'utf8');
        return { file: relative(root, join(rulesDir, f)), title: text.match(/^#\s+(.+)$/m)?.[1] || f, source: text.match(/^source:\s*(.+)$/m)?.[1] || null };
      })
    : [];
  return {
    project_root: root,
    rules_dir: rulesDir,
    pending,
    runs: runDirs(root).filter((r) => r.updated >= since || pending.includes(r.rel)).map((r) => traces(root, r)).filter((t) => t.questions.length || t.decisions || t.failing_reports.length || t.lessons),
    rules,
  };
}

export function markMined(root, runs) {
  const ledger = readLedger(root);
  const at = new Date().toISOString();
  for (const run of runs) ledger.mined[run] = at;
  writeFileSync(ledgerPath(root), JSON.stringify(ledger, null, 2) + '\n');
  return runs.length;
}
