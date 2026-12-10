import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, runScript, writeFile } from '../helpers.mjs';
import { collect, deleteRule, editRule, history, learningEnabled, learningRoot, markMined, pendingRuns, writeRule } from '../../plugin/scripts/lib/learn.mjs';

const PROGRESS = `# Progress

- step 1 done

## Lessons

- The API returns dates in UTC: convert before display.
- Run the seeder before the e2e tests.

## Next

- nothing
`;

function addRun(dir, rel, { state = {}, files = {} } = {}) {
  const [ticket, workflow] = rel.split('/');
  writeFile(dir, `.forge/runs/${rel}/state.json`, JSON.stringify({ ticket_id: ticket, workflow_id: workflow, created_at: '2026-12-01T00:00:00Z', steps: [], ...state }));
  for (const [file, text] of Object.entries(files)) writeFile(dir, `.forge/runs/${rel}/${file}`, text);
  return join(dir, '.forge', 'runs', ticket, workflow);
}

const FAILING_STEPS = [
  { id: 'verify', skill: 'forge:verify', history: [{ verdict: 'fail', report: 'verify-1.md' }, { verdict: 'pass', report: 'verify-2.md' }] },
  { id: 'runtime', skill: 'forge:runtime', history: [{ verdict: 'blocked', report: 'runtime-1.md' }, { verdict: 'fail' }] },
];

function setTime(path, date) {
  utimesSync(path, date, date);
}

test('collect: lessons from progress.md, failing reports, answered questions and decisions; empty runs left out', (t) => {
  const dir = makeProject(t);
  addRun(dir, '12/dev', { files: { 'progress.md': PROGRESS } });
  addRun(dir, '13/dev', { state: { steps: FAILING_STEPS } });
  addRun(dir, '14/dev', { files: { 'answered/002.md': 'Second answer', 'answered/001.md': 'First answer', 'decisions.md': 'Use UTC everywhere' } });
  addRun(dir, '15/dev', { files: { 'progress.md': '# Progress\n\n- nothing learned\n' } });
  writeFile(dir, '.forge/runs/16/dev/progress.md', '## Lessons\n- no state, not a run\n');

  const result = collect(dir);
  assert.equal(result.project_root, dir);
  assert.equal(result.rules_dir, join(dir, '.forge', 'rules'));
  assert.deepEqual(result.pending.sort(), ['.forge/runs/12/dev', '.forge/runs/13/dev', '.forge/runs/14/dev', '.forge/runs/15/dev']);
  const runs = Object.fromEntries(result.runs.map((r) => [r.run, r]));
  assert.deepEqual(Object.keys(runs).sort(), ['.forge/runs/12/dev', '.forge/runs/13/dev', '.forge/runs/14/dev']);
  assert.equal(runs['.forge/runs/12/dev'].lessons, '- The API returns dates in UTC: convert before display.\n- Run the seeder before the e2e tests.');
  assert.equal(runs['.forge/runs/12/dev'].ticket, '12');
  assert.equal(runs['.forge/runs/12/dev'].workflow, 'dev');
  assert.deepEqual(runs['.forge/runs/13/dev'].failing_reports, [
    { step: 'verify', skill: 'forge:verify', verdict: 'fail', report: '.forge/runs/13/dev/verify-1.md' },
    { step: 'runtime', skill: 'forge:runtime', verdict: 'blocked', report: '.forge/runs/13/dev/runtime-1.md' },
  ]);
  assert.deepEqual(runs['.forge/runs/14/dev'].questions, ['First answer', 'Second answer']);
  assert.equal(runs['.forge/runs/14/dev'].decisions, 'Use UTC everywhere');
  assert.deepEqual(result.rules, []);
});

test('collect: a Lessons section at the end of the file is read until the end', (t) => {
  const dir = makeProject(t);
  addRun(dir, '12/dev', { files: { 'progress.md': '# Progress\n\n### Lessons learned\n- one\n- two\n' } });
  assert.equal(collect(dir).runs[0].lessons, '- one\n- two');
});

test('collect: the lessons of a long progress.md are still found', (t) => {
  const dir = makeProject(t);
  const log = Array.from({ length: 120 }, (_, i) => `- step ${i}: ran the checks, all green`).join('\n');
  addRun(dir, '12/dev', { files: { 'progress.md': `# Progress\n\n${log}\n\n## Lessons\n\n- Keep migrations reversible.\n` } });
  assert.equal(collect(dir).runs[0]?.lessons, '- Keep migrations reversible.');
});

test('collect: runs older than 90 days are only read when pending', (t) => {
  const dir = makeProject(t);
  const old = addRun(dir, '12/dev', { files: { 'progress.md': PROGRESS } });
  const longAgo = new Date(Date.now() - 200 * 864e5);
  setTime(join(old, 'state.json'), longAgo);
  assert.equal(collect(dir).runs.length, 1);
  markMined(dir, ['.forge/runs/12/dev']);
  assert.deepEqual(collect(dir).runs, []);
});

test('pendingRuns and markMined: a read run is pending again once it changes', (t) => {
  const dir = makeProject(t);
  const run12 = addRun(dir, '12/dev');
  addRun(dir, '13/review');
  assert.deepEqual(pendingRuns(dir).sort(), ['.forge/runs/12/dev', '.forge/runs/13/review']);
  assert.equal(markMined(dir, ['.forge/runs/12/dev']), 1);
  assert.deepEqual(pendingRuns(dir), ['.forge/runs/13/review']);
  const ledger = JSON.parse(readFileSync(join(dir, '.forge', 'runs', 'learned.json'), 'utf8'));
  assert.ok(ledger.mined['.forge/runs/12/dev']);
  setTime(join(run12, 'state.json'), new Date(Date.now() + 60_000));
  assert.deepEqual(pendingRuns(dir).sort(), ['.forge/runs/12/dev', '.forge/runs/13/review']);
});

test('pendingRuns: no runs folder, nothing pending', (t) => {
  const dir = makeProject(t);
  assert.deepEqual(pendingRuns(dir), []);
});

test('pendingRuns: runs live where paths.runs says', (t) => {
  const dir = makeProject(t, { config: { paths: { runs: 'var/forge-runs' } } });
  writeFile(dir, 'var/forge-runs/7/dev/state.json', JSON.stringify({ ticket_id: '7', steps: [] }));
  assert.deepEqual(pendingRuns(dir), ['var/forge-runs/7/dev']);
});

test('learningEnabled: on by default, off with learn.auto false', (t) => {
  assert.equal(learningEnabled(makeProject(t)), true);
  assert.equal(learningEnabled(makeProject(t, { config: { learn: { auto: false } } })), false);
});

test('writeRule: a rule file with front matter, its sentence as heading and evidence paths', (t) => {
  const dir = makeProject(t);
  const file = writeRule(dir, { id: 'utc-dates', title: 'Convert API dates\nfrom UTC.', body: '\nWhy: users saw wrong times.\n', evidence: ['12/dev'] });
  assert.equal(file, '.forge/rules/utc-dates.md');
  const text = readFileSync(join(dir, file), 'utf8');
  assert.match(text, /^---\nid: utc-dates\nenforced_by: text\nsource: written in the app on \d{4}-\d{2}-\d{2}\nevidence: \.forge\/runs\/12\/dev\n---\n/);
  assert.match(text, /\n# Convert API dates from UTC\.\n\nWhy: users saw wrong times\.\n$/);
  assert.deepEqual(collect(dir).rules, [{ file: '.forge/rules/utc-dates.md', title: 'Convert API dates from UTC.', source: text.match(/^source: (.+)$/m)[1] }]);
});

test('writeRule: refuses a bad id, an empty sentence and a duplicate', (t) => {
  const dir = makeProject(t);
  assert.throws(() => writeRule(dir, { id: 'Bad Id', title: 'x' }), /rule id must be lowercase words joined by dashes/);
  assert.throws(() => writeRule(dir, { id: '../escape', title: 'x' }), /rule id/);
  assert.throws(() => writeRule(dir, { id: 'ok-id', title: '  ' }), /write the rule in one sentence/);
  writeRule(dir, { id: 'ok-id', title: 'A rule.' });
  assert.throws(() => writeRule(dir, { id: 'ok-id', title: 'Again.' }), /a rule named "ok-id" already exists/);
});

test('editRule and deleteRule: only rule files inside the rules folder', (t) => {
  const dir = makeProject(t);
  const file = writeRule(dir, { id: 'one-rule', title: 'One rule.' });
  editRule(dir, file, '# One better rule.\n\nBody');
  assert.equal(readFileSync(join(dir, file), 'utf8'), '# One better rule.\n\nBody\n');
  assert.throws(() => editRule(dir, file, 'no heading'), /needs its sentence as a "# " heading/);
  assert.throws(() => editRule(dir, '.forge/config.json', '# hijack'), /no such rule/);
  assert.throws(() => editRule(dir, '.forge/rules/../config.json', '# hijack'), /no such rule/);
  assert.throws(() => deleteRule(dir, '.forge/rules/missing.md'), /no such rule/);
  assert.throws(() => deleteRule(dir, 'README.md'), /no such rule/);
  deleteRule(dir, file);
  assert.equal(existsSync(join(dir, file)), false);
});

test('history: rules with evidence relative to the runs folder, runs newest first with what they left', (t) => {
  const dir = makeProject(t, { config: { learn: { auto: false } } });
  const older = addRun(dir, '12/dev', { files: { 'progress.md': PROGRESS, 'answered/001.md': 'yes' } });
  const newer = addRun(dir, '13/dev', { state: { steps: FAILING_STEPS }, files: { 'decisions.md': 'd' } });
  setTime(join(older, 'state.json'), new Date(Date.now() - 3_600_000));
  setTime(join(newer, 'state.json'), new Date(Date.now() - 60_000));
  markMined(dir, ['.forge/runs/12/dev']);
  writeRule(dir, { id: 'utc-dates', title: 'Use UTC.', evidence: ['12/dev', '13/dev'] });

  const h = history(dir);
  assert.equal(h.enabled, false);
  assert.equal(h.rules_dir, '.forge/rules');
  assert.equal(h.runs_dir, '.forge/runs');
  assert.equal(h.rules.length, 1);
  assert.deepEqual(h.rules[0].evidence, ['12/dev', '13/dev']);
  assert.equal(h.rules[0].enforced_by, 'text');
  assert.deepEqual(h.runs.map((r) => r.dir), ['13/dev', '12/dev']);
  const [run13, run12] = h.runs;
  assert.equal(run13.read_at, null);
  assert.deepEqual(run13.failing, [{ step: 'verify', skill: 'forge:verify', verdict: 'fail' }, { step: 'runtime', skill: 'forge:runtime', verdict: 'blocked' }]);
  assert.equal(run13.decisions, true);
  assert.equal(run13.questions, 0);
  assert.ok(run12.read_at);
  assert.equal(run12.questions, 1);
  assert.match(run12.lessons, /dates in UTC/);
});

test('learningRoot: from a worktree, the main checkout that owns the runs', (t) => {
  const dir = makeProject(t);
  const worktree = join(dir, '..', `${dir.split('/').pop()}-wt`);
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'wt', worktree], { cwd: dir, stdio: 'pipe' });
  t.after(() => execFileSync('rm', ['-rf', worktree]));
  assert.equal(realpathSync(learningRoot(worktree)), realpathSync(dir));
  assert.equal(realpathSync(learningRoot(dir)), realpathSync(dir));
});

test('learn.mjs pending, collect and mark from the CLI', (t) => {
  const dir = makeProject(t, { config: { learn: { auto: false } } });
  addRun(dir, '12/dev', { files: { 'progress.md': PROGRESS } });
  const pending = runScript('learn.mjs', ['pending'], { cwd: dir });
  assert.equal(pending.code, 0, pending.stderr);
  assert.deepEqual(pending.json, { enabled: false, runs: ['.forge/runs/12/dev'] });
  const collected = runScript('learn.mjs', ['collect'], { cwd: dir });
  assert.equal(collected.code, 0, collected.stderr);
  assert.equal(collected.json.runs[0].run, '.forge/runs/12/dev');
  const marked = runScript('learn.mjs', ['mark', '.forge/runs/12/dev'], { cwd: dir });
  assert.deepEqual(marked.json, { ok: true, marked: 1 });
  assert.deepEqual(runScript('learn.mjs', ['pending'], { cwd: dir }).json.runs, []);
});

test('learn.mjs from a worktree reads the runs of the main checkout', (t) => {
  const dir = makeProject(t);
  addRun(dir, '12/dev');
  const worktree = join(dir, '..', `${dir.split('/').pop()}-wt`);
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'wt', worktree], { cwd: dir, stdio: 'pipe' });
  t.after(() => execFileSync('rm', ['-rf', worktree]));
  const res = runScript('learn.mjs', ['pending'], { cwd: worktree });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.runs, ['.forge/runs/12/dev']);
});

test('learn.mjs: usage errors and no project', (t) => {
  const dir = makeProject(t);
  const mark = runScript('learn.mjs', ['mark'], { cwd: dir });
  assert.equal(mark.code, 1);
  assert.match(mark.stderr, /usage: learn\.mjs mark/);
  const unknown = runScript('learn.mjs', ['forget'], { cwd: dir });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /usage: learn\.mjs pending \| collect \| mark/);
  const outside = runScript('learn.mjs', ['pending'], { cwd: makeProject(t, { config: null }) });
  assert.equal(outside.code, 1);
  assert.match(outside.stderr, /no \.forge\/config\.json here or above/);
});
