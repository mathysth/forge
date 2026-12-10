import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fakeBin, makeProject, runScript, writeFile } from '../helpers.mjs';
import { MAP_OFF } from '../../plugin/scripts/lib/map.mjs';

const NO_GRAPHIFY = process.env.PATH.split(':').filter((d) => d && !existsSync(join(d, 'graphify'))).join(':');

const run = (dir, args, { env = {}, cwd = dir } = {}) => runScript('run.mjs', args, { cwd, env: { PATH: NO_GRAPHIFY, ...env } });

function ok(dir, args, options) {
  const res = run(dir, args, options);
  assert.equal(res.code, 0, `run.mjs ${args.join(' ')} failed: ${res.stderr}`);
  return res.json;
}

function refused(dir, args, pattern) {
  const res = run(dir, args);
  assert.equal(res.code, 1, `run.mjs ${args.join(' ')} should fail: ${res.stdout}`);
  assert.match(res.stderr, pattern);
  return res;
}

const step = (id, extra = {}) => ({ id, skill: `skill-${id}`, map: false, ...extra });
const wf = (steps, extra = {}) => ({ version: 2, steps, ...extra });
const state = (dir, runDir) => JSON.parse(readFileSync(join(dir, runDir, 'state.json'), 'utf8'));
const report = (dir, runDir, file) => writeFile(join(dir, runDir), file, '# report\n');

const loopWorkflow = (max = 2) => wf([
  step('impl'),
  step('check', { verdict: true }),
  step('fix', { args: '{run_dir} {failed_reports}' }),
  step('report'),
], { loops: [{ id: 'quality', checks: ['check'], fix: 'fix', max }] });

function verdict(dir, runDir, id, value) {
  const next = ok(dir, ['next', runDir]);
  assert.equal(next.step.id, id);
  writeFile(dir, next.report_path, `# ${value}\n`);
  return ok(dir, ['done', runDir, id, '--verdict', value]);
}

test('start: run ids from tickets, issues and merge requests', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]) } });
  const cases = {
    12: '12',
    '#12': '12',
    'ABC-12': 'ABC-12',
    'https://gitlab.com/g/p/-/issues/7': '7',
    'https://gitlab.com/g/p/-/work_items/8': '8',
    'https://github.com/o/r/issues/9': '9',
    'https://linear.app/team/issue/ENG-42/some-title': 'ENG-42',
    'https://x.atlassian.net/browse/PROJ-5': 'PROJ-5',
    '!12': 'mr-12',
    'https://gitlab.com/g/p/-/merge_requests/34': 'mr-34',
    'https://github.com/o/r/pull/5': 'mr-5',
    'tickets/login.md': 'tickets-login',
  };
  const seen = new Set();
  for (const [ref, id] of Object.entries(cases)) {
    const res = ok(dir, ['start', ref, '--workflow', 'dev']);
    assert.equal(res.ticket_id, id, ref);
    assert.equal(res.run_dir, join('.forge', 'runs', id, 'dev'), ref);
    assert.equal(res.resumed, seen.has(id), ref);
    seen.add(id);
    assert.ok(existsSync(join(dir, res.run_dir, 'state.json')), ref);
    assert.ok(existsSync(join(dir, res.run_dir, 'reports')), ref);
  }
});

test('start: a description gets new-<slug> without accents, cut at 40 characters', (t) => {
  const dir = makeProject(t, { workflows: { idea: wf([step('a')], { input: 'text' }) } });
  assert.equal(ok(dir, ['start', 'Créer une page d\'accueil élégante']).ticket_id, 'new-creer-une-page-d-accueil-elegante');
  const long = ok(dir, ['start', 'add a very long description that goes on and on beyond forty characters']);
  assert.equal(long.ticket_id, 'new-add-a-very-long-description-that-goes-on');
  assert.ok(long.ticket_id.length <= 44);
  assert.doesNotMatch(long.ticket_id, /-$/);
});

test('start: picks the workflow by the kind of input', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]), mr: wf([step('b')], { input: 'merge-request' }) } });
  assert.equal(ok(dir, ['start', '12']).workflow, 'dev');
  assert.equal(ok(dir, ['start', '!3']).workflow, 'mr');
  refused(dir, ['start', 'a description'], /forge: no workflow starts from a text/);
  refused(dir, ['start', '12', '--workflow', 'ghost'], /no workflow named "ghost"/);
});

test('start: refuses without a project, a workflow, or with an invalid workflow', (t) => {
  refused(makeProject(t, { config: null }), ['start', '12'], /no \.forge\/config\.json found/);
  refused(makeProject(t), ['start', '12'], /this project has no workflow yet/);
  refused(makeProject(t, { workflows: { dev: wf([step('a', { stop: 'later' })]) } }), ['start', '12'], /workflow "dev" is invalid:\n- steps\[0\] \(a\)\.stop must be/);
  refused(makeProject(t, { workflows: { dev: wf([step('a', { rules: [{ if: 'x', then: 'switch', workflow: 'ghost' }] })]) } }), ['start', '12'], /a rule switches to "ghost", which does not exist/);
  refused(makeProject(t), ['start'], /usage: run\.mjs start <ref>/);
  refused(makeProject(t), ['frobnicate'], /usage: run\.mjs start\|next/);
});

test('start: an existing run is resumed, not reset', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a'), step('b')]) } });
  const first = ok(dir, ['start', '12']);
  assert.deepEqual(first.steps, ['a:pending', 'b:pending']);
  ok(dir, ['done', first.run_dir, 'a']);
  const again = ok(dir, ['start', '#12']);
  assert.equal(again.resumed, true);
  assert.equal(again.run_dir, first.run_dir);
  assert.equal(again.base, 'main');
  assert.equal(again.workflow, 'dev');
  assert.equal(state(dir, first.run_dir).steps[0].status, 'done');
  assert.equal(ok(dir, ['next', first.run_dir]).step.id, 'b');
});

test('start: --base must exist; default from config', (t) => {
  const dir = makeProject(t, { config: { branch: { base: 'main' } }, workflows: { dev: wf([step('a', { args: '{base}' })]) } });
  refused(dir, ['start', '12', '--base', 'nope'], /base branch "nope" not found locally or on origin/);
  execFileSync('git', ['branch', 'develop'], { cwd: dir });
  const res = ok(dir, ['start', '12', '--base', 'develop']);
  assert.equal(res.base, 'develop');
  assert.equal(ok(dir, ['next', res.run_dir]).step.args, 'develop');
  assert.equal(ok(dir, ['start', '13']).base, 'main');
});

test('start: worktree per ticket when enabled, none for a description', (t) => {
  const dir = makeProject(t, {
    config: { worktree: { enabled: true, copy: ['.env'], setup: 'npm ci' } },
    files: { 'README.md': 'hello\n' },
    workflows: {
      dev: wf([step('a', { args: '{project_root} {run_dir}' })]),
      idea: wf([step('a', { args: '{project_root}' })], { input: 'text' }),
    },
  });
  writeFile(dir, '.env', 'SECRET=1\n');
  const res = ok(dir, ['start', '12']);
  const worktree = join(dir, '.forge', 'worktrees', '12');
  assert.deepEqual(res.worktree, { path: worktree, created: true, setup: 'npm ci' });
  assert.equal(res.run_dir, join(dir, '.forge', 'runs', '12', 'dev'));
  assert.ok(existsSync(join(worktree, 'README.md')));
  assert.equal(readFileSync(join(worktree, '.env'), 'utf8'), 'SECRET=1\n');
  assert.match(execFileSync('git', ['worktree', 'list'], { cwd: dir, encoding: 'utf8' }), /\.forge\/worktrees\/12 .*\(detached HEAD\)/);
  assert.equal(ok(dir, ['next', res.run_dir]).step.args, `${worktree} ${res.run_dir}`);

  const again = ok(dir, ['start', '12']);
  assert.deepEqual(again.worktree, { path: worktree, created: false });

  const text = ok(dir, ['start', 'add a dark mode']);
  assert.equal(text.worktree, undefined);
  assert.equal(text.run_dir, join(dir, '.forge', 'runs', 'new-add-a-dark-mode', 'idea'));
  assert.equal(ok(dir, ['next', text.run_dir]).step.args, dir);
  assert.equal(existsSync(join(dir, '.forge', 'worktrees', 'new-add-a-dark-mode')), false);
});

test('next: placeholders filled, {failed_reports} empty outside a fix step', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a', { args: '{input}|{ticket_ref}|{ticket_id}|{run_dir}|{base}|{project_root}|{failed_reports}|' })]) } });
  const res = ok(dir, ['start', 'https://gitlab.com/g/p/-/issues/7']);
  const next = ok(dir, ['next', res.run_dir]);
  assert.equal(next.step.args, `https://gitlab.com/g/p/-/issues/7|https://gitlab.com/g/p/-/issues/7|7|${res.run_dir}|main|${dir}||`);
  assert.equal(state(dir, res.run_dir).steps[0].args, `https://gitlab.com/g/p/-/issues/7|https://gitlab.com/g/p/-/issues/7|7|${res.run_dir}|main|${dir}|{failed_reports}|`);
});

test('next: what the agent gets for a step', (t) => {
  const dir = makeProject(t, {
    workflows: {
      dev: wf([
        step('a', { context: 'main', notes: 'step notes' }),
        step('b', { model: 'opus' }),
        step('c', { effort: 'low', agent: 'general-purpose' }),
        step('d', { context: 'fresh', verdict: true }),
      ], { notes: 'workflow notes' }),
    },
  });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  const a = ok(dir, ['next', runDir]);
  assert.equal(a.stop, false);
  assert.equal(a.step.id, 'a');
  assert.equal(a.step.skill, 'skill-a');
  assert.equal(a.step.context, 'main');
  assert.equal(a.step.notes, 'workflow notes\n\nstep notes');
  assert.equal(a.step.map, MAP_OFF);
  assert.equal(a.report_path, undefined);
  for (const hidden of ['history', 'runs', 'status', 'verdict', 'report', 'rules']) assert.equal(a.step[hidden], undefined, hidden);
  ok(dir, ['done', runDir, 'a']);

  const b = ok(dir, ['next', runDir]);
  assert.equal(b.step.context, 'fresh');
  assert.equal(b.step.model, 'opus');
  assert.equal(b.step.notes, 'workflow notes');
  ok(dir, ['done', runDir, 'b']);

  const c = ok(dir, ['next', runDir]);
  assert.equal(c.step.context, 'fresh');
  assert.equal(c.step.effort, 'low');
  assert.equal(c.step.agent, 'general-purpose');
  ok(dir, ['done', runDir, 'c']);

  const d = ok(dir, ['next', runDir]);
  assert.equal(d.step.verdict_required, true);
  assert.equal(d.report_path, `${runDir}/reports/d.1.md`);
});

test('done: unknown, not pending, and the end of the run', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  refused(dir, ['done', runDir, 'ghost'], /unknown step "ghost"/);
  assert.deepEqual(ok(dir, ['done', runDir, 'a']), { ok: true, step: 'a', stop: false, awaiting: null });
  refused(dir, ['done', runDir, 'a'], /step "a" is done, not pending/);
  const end = ok(dir, ['next', runDir]);
  assert.equal(end.done, true);
  assert.equal(end.run_dir, runDir);
  refused(dir, ['next', '.forge/runs/99/dev'], /no run state at/);
});

test('done: a verdict step needs --verdict and its report', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('check', { verdict: true })]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  refused(dir, ['done', runDir, 'check'], /step check needs --verdict pass\|fail\|blocked/);
  refused(dir, ['done', runDir, 'check', '--verdict', 'maybe'], /needs --verdict/);
  refused(dir, ['done', runDir, 'check', '--verdict', 'pass'], new RegExp(`must write its report first: ${runDir}/reports/check\\.1\\.md`));
  assert.equal(state(dir, runDir).steps[0].runs, 0);
  refused(dir, ['done', runDir, 'check', '--verdict', 'pass', '--report', 'mine.md'], /must write its report first: .*\/mine\.md/);

  report(dir, runDir, 'mine.md');
  ok(dir, ['done', runDir, 'check', '--verdict', 'blocked', '--report', 'mine.md']);
  const check = state(dir, runDir).steps[0];
  assert.equal(check.verdict, 'blocked');
  assert.equal(check.report, 'mine.md');
  assert.equal(check.runs, 1);
});

test('done: declared outputs must exist', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('plan', { outputs: ['plan.md', 'contract.json'] })]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  refused(dir, ['done', runDir, 'plan'], /step plan declared outputs that do not exist yet: plan\.md, contract\.json/);
  writeFile(join(dir, runDir), 'plan.md', 'x');
  refused(dir, ['done', runDir, 'plan'], /do not exist yet: contract\.json$/m);
  writeFile(join(dir, runDir), 'contract.json', '{}');
  ok(dir, ['done', runDir, 'plan']);
});

test('loop: the fix step is skipped when every check passed', (t) => {
  const dir = makeProject(t, { workflows: { dev: loopWorkflow() } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  ok(dir, ['done', runDir, 'impl']);
  verdict(dir, runDir, 'check', 'pass');
  assert.equal(ok(dir, ['next', runDir]).step.id, 'report');
  const fix = state(dir, runDir).steps.find((s) => s.id === 'fix');
  assert.equal(fix.status, 'skipped');
  assert.equal(fix.history[0].skipped, 'all checks passed');
});

test('loop: a failed check runs the fix, checks run again, then max rounds skip the fix', (t) => {
  const dir = makeProject(t, { workflows: { dev: loopWorkflow(2) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  ok(dir, ['done', runDir, 'impl']);

  verdict(dir, runDir, 'check', 'fail');
  const fix1 = ok(dir, ['next', runDir]);
  assert.equal(fix1.step.id, 'fix');
  assert.deepEqual(fix1.loop, { id: 'quality', round: 1, max: 2 });
  assert.deepEqual(fix1.failed_checks, [{ id: 'check', report: `${runDir}/reports/check.1.md` }]);
  assert.equal(fix1.step.args, `${runDir} ${runDir}/reports/check.1.md`);
  assert.equal(fix1.retry, undefined);
  ok(dir, ['done', runDir, 'fix']);

  const recheck = ok(dir, ['next', runDir]);
  assert.equal(recheck.step.id, 'check');
  assert.equal(recheck.report_path, `${runDir}/reports/check.2.md`);
  assert.equal(ok(dir, ['status', runDir]).loops[0], 'quality: 1/2');

  verdict(dir, runDir, 'check', 'fail');
  const fix2 = ok(dir, ['next', runDir]);
  assert.equal(fix2.step.id, 'fix');
  assert.deepEqual(fix2.loop, { id: 'quality', round: 2, max: 2 });
  assert.equal(fix2.failed_checks[0].report, `${runDir}/reports/check.2.md`);
  assert.match(fix2.retry, /^Round 1 did not fix it\./);
  ok(dir, ['done', runDir, 'fix']);

  verdict(dir, runDir, 'check', 'fail');
  assert.equal(ok(dir, ['next', runDir]).step.id, 'report');
  const fix = state(dir, runDir).steps.find((s) => s.id === 'fix');
  assert.equal(fix.status, 'skipped');
  assert.equal(fix.runs, 2);
  assert.equal(fix.history.at(-1).skipped, 'max rounds (2) reached');
  assert.equal(ok(dir, ['status', runDir]).loops[0], 'quality: 2/2');
});

test('loop: a check that passes after a fix ends the loop', (t) => {
  const dir = makeProject(t, { workflows: { dev: loopWorkflow(3) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  ok(dir, ['done', runDir, 'impl']);
  verdict(dir, runDir, 'check', 'fail');
  ok(dir, ['done', runDir, 'fix']);
  verdict(dir, runDir, 'check', 'pass');
  assert.equal(ok(dir, ['next', runDir]).step.id, 'report');
  assert.equal(state(dir, runDir).steps.find((s) => s.id === 'fix').history.at(-1).skipped, 'all checks passed');
});

test('loop: a blocked check does not run the fix', (t) => {
  const dir = makeProject(t, { workflows: { dev: loopWorkflow() } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  ok(dir, ['done', runDir, 'impl']);
  verdict(dir, runDir, 'check', 'blocked');
  assert.equal(ok(dir, ['next', runDir]).step.id, 'report');
  assert.equal(state(dir, runDir).steps.find((s) => s.id === 'fix').status, 'skipped');
});

test('stop always: confirm, then resume', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('report', { stop: 'always' }), step('ship')]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  const done = ok(dir, ['done', runDir, 'report']);
  assert.equal(done.stop, true);
  assert.deepEqual(done.awaiting, { type: 'confirm', step: 'report' });
  assert.match(done.message, /^Step "report" asks for a stop\. Show the user its result and wait/);

  const next = ok(dir, ['next', runDir]);
  assert.equal(next.stop, true);
  assert.deepEqual(next.awaiting, { type: 'confirm', step: 'report' });
  refused(dir, ['done', runDir, 'ship'], /run is stopped \(confirm\); clear the stop first/);
  refused(dir, ['answered', runDir], /run is not waiting on questions/);

  writeFile(join(dir, runDir), 'final.md', '# final\n');
  assert.match(ok(dir, ['next', runDir]).message, new RegExp(`Show the user its result \\(${runDir}/final\\.md\\)`));

  assert.deepEqual(ok(dir, ['resume', runDir]), { ok: true });
  const after = state(dir, runDir);
  assert.equal(after.awaiting, null);
  assert.equal(after.confirmed.length, 1);
  assert.equal(after.declined, undefined);
  assert.equal(ok(dir, ['next', runDir]).step.id, 'ship');
  refused(dir, ['resume', runDir], /run is not waiting on a confirmation/);
});

test('stop: the final.md hint works from a subfolder of the project', (t) => {
  const dir = makeProject(t, { files: { 'src/a.js': 'a\n' }, workflows: { dev: wf([step('report', { stop: 'always' })]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  writeFile(join(dir, runDir), 'final.md', '# final\n');
  const done = ok(dir, ['done', runDir, 'report'], { cwd: join(dir, 'src') });
  assert.match(done.message, /final\.md/);
});

test('stop if-questions: questions.md stops the run until answered with decisions.md', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('plan', { stop: 'if-questions' }), step('impl')]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  writeFile(join(dir, runDir), 'questions.md', '1. Which colour?\n');
  const done = ok(dir, ['done', runDir, 'plan']);
  assert.deepEqual(done.awaiting, { type: 'questions', step: 'plan' });
  assert.match(done.message, new RegExp(`^Ask the user the questions in ${runDir}/questions\\.md, append their answers verbatim to ${runDir}/decisions\\.md, then run: run\\.mjs answered ${runDir}$`));
  assert.equal(ok(dir, ['next', runDir]).awaiting.type, 'questions');
  refused(dir, ['resume', runDir], /not waiting on a confirmation/);

  refused(dir, ['answered', runDir], /append the answers to decisions\.md before clearing the stop/);
  writeFile(join(dir, runDir), 'decisions.md', 'Blue.\n');
  assert.deepEqual(ok(dir, ['answered', runDir]), { ok: true, awaiting: null });
  assert.equal(existsSync(join(dir, runDir, 'questions.md')), false);
  const archived = readdirSync(join(dir, runDir, 'answered'));
  assert.equal(archived.length, 1);
  assert.match(archived[0], /^plan-\d+\.md$/);
  assert.equal(ok(dir, ['next', runDir]).step.id, 'impl');
});

test('stop if-questions: no questions, no stop', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('plan', { stop: 'if-questions' })]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  assert.equal(ok(dir, ['done', runDir, 'plan']).stop, false);
});

test('stop never ignores questions.md', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('plan')]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  writeFile(join(dir, runDir), 'questions.md', '?\n');
  assert.equal(ok(dir, ['done', runDir, 'plan']).stop, false);
});

test('stop always with questions: answered leads to the confirmation', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('plan', { stop: 'always' })]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  writeFile(join(dir, runDir), 'questions.md', '?\n');
  assert.equal(ok(dir, ['done', runDir, 'plan']).awaiting.type, 'questions');
  writeFile(join(dir, runDir), 'decisions.md', 'yes\n');
  assert.deepEqual(ok(dir, ['answered', runDir]).awaiting, { type: 'confirm', step: 'plan' });
});

test('rules: listed in next, a stop rule waits and resume records the decline', (t) => {
  const dir = makeProject(t, {
    workflows: {
      dev: wf([step('plan', { rules: [{ if: 'the ticket is a duplicate', then: 'stop' }, { if: 'backend work', then: 'switch', workflow: 'back' }] }), step('impl')]),
      back: wf([step('b')], { input: 'merge-request' }),
    },
  });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  assert.deepEqual(ok(dir, ['next', runDir]).step.rules, [
    { n: 0, if: 'the ticket is a duplicate', then: 'stop and tell the user' },
    { n: 1, if: 'backend work', then: 'switch to workflow back' },
  ]);
  refused(dir, ['done', runDir, 'plan', '--rule', '5', '--reason', 'x'], /step plan has no rule 5/);
  refused(dir, ['done', runDir, 'plan', '--rule', '0'], /--rule needs --reason/);
  refused(dir, ['done', runDir, 'plan', '--rule', '0', '--reason', '  '], /--rule needs --reason/);
  assert.equal(state(dir, runDir).steps[0].status, 'pending');

  const done = ok(dir, ['done', runDir, 'plan', '--rule', '0', '--reason', 'same as #11']);
  assert.deepEqual(done.awaiting, { type: 'rule', step: 'plan', if: 'the ticket is a duplicate', reason: 'same as #11' });
  assert.match(done.message, /^Rule of step "plan": "the ticket is a duplicate" \(same as #11\)\. Tell the user and wait\./);
  refused(dir, ['switch', runDir], /run is not waiting on a workflow switch/);

  ok(dir, ['resume', runDir]);
  const after = state(dir, runDir);
  assert.equal(after.declined.length, 1);
  assert.equal(after.declined[0].type, 'rule');
  assert.equal(after.steps[0].history.at(-1).rule, 0);
  assert.equal(after.steps[0].history.at(-1).reason, 'same as #11');
  assert.equal(ok(dir, ['next', runDir]).step.id, 'impl');
});

test('rules: a switch rule asks, then switch starts the target run', (t) => {
  const dir = makeProject(t, {
    workflows: {
      dev: wf([step('plan', { rules: [{ if: 'backend work', then: 'switch', workflow: 'back' }] }), step('impl')]),
      back: wf([step('b', { args: '{ticket_id} {base}' })], { input: 'merge-request' }),
    },
  });
  execFileSync('git', ['branch', 'develop'], { cwd: dir });
  const { run_dir: runDir } = ok(dir, ['start', '12', '--base', 'develop']);
  const done = ok(dir, ['done', runDir, 'plan', '--rule', '0', '--reason', 'only the API changes']);
  assert.deepEqual(done.awaiting, { type: 'switch', workflow: 'back', ask: true, step: 'plan', if: 'backend work', reason: 'only the API changes' });
  assert.match(done.message, /Ask the user whether to switch to the workflow "back"\. Yes: run "run\.mjs switch/);

  const switched = ok(dir, ['switch', runDir]);
  assert.equal(switched.ok, true);
  assert.equal(switched.workflow, 'back');
  assert.equal(switched.run_dir, join('.forge', 'runs', '12', 'back'));
  assert.equal(switched.base, 'develop');
  assert.equal(switched.switched_from.workflow, 'dev');
  assert.equal(switched.switched_from.reason, 'only the API changes');
  assert.equal(ok(dir, ['next', switched.run_dir]).step.args, '12 develop');

  const moved = ok(dir, ['next', runDir]);
  assert.equal(moved.done, true);
  assert.equal(moved.switched_to.workflow, 'back');
  assert.match(moved.message, /^This run moved to the workflow "back": continue with \.forge\/runs\/12\/back\.$/);
  assert.equal(ok(dir, ['status', runDir]).switched_to.run_dir, switched.run_dir);
});

test('rules: a switch with ask false tells instead of asking', (t) => {
  const dir = makeProject(t, {
    workflows: {
      dev: wf([step('plan', { rules: [{ if: 'backend', then: 'switch', workflow: 'back', ask: false }] })]),
      back: wf([step('b')], { input: 'merge-request' }),
    },
  });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  const done = ok(dir, ['done', runDir, 'plan', '--rule', '0', '--reason', 'r']);
  assert.equal(done.awaiting.ask, false);
  assert.match(done.message, /Tell the user in one line that you switch to the workflow "back"/);
  ok(dir, ['resume', runDir]);
  assert.equal(state(dir, runDir).declined[0].type, 'switch');
});

test('rules: a description run switches with the ticket it created', (t) => {
  const dir = makeProject(t, {
    workflows: {
      idea: wf([step('create', { rules: [{ if: 'ticket created', then: 'switch', workflow: 'dev', ask: false }] })], { input: 'text' }),
      dev: wf([step('a', { args: '{input} {ticket_id}' })]),
    },
  });
  const { run_dir: runDir } = ok(dir, ['start', 'add a dark mode']);
  writeFile(join(dir, runDir), 'ticket.json', JSON.stringify({ id: 42, url: 'https://gitlab.com/g/p/-/issues/42' }));
  ok(dir, ['done', runDir, 'create', '--rule', '0', '--reason', 'created #42']);
  const switched = ok(dir, ['switch', runDir]);
  assert.equal(switched.ticket_id, '42');
  assert.equal(switched.run_dir, join('.forge', 'runs', '42', 'dev'));
  assert.equal(ok(dir, ['next', switched.run_dir]).step.args, 'https://gitlab.com/g/p/-/issues/42 42');
  assert.equal(state(dir, switched.run_dir).switched_from.workflow, 'idea');
});

test('description run: {input}, {ticket_ref} and {ticket_id} become the created ticket', (t) => {
  const args = '{input}|{ticket_ref}|{ticket_id}';
  const dir = makeProject(t, { workflows: { idea: wf([step('draft', { args }), step('create', { args }), step('after', { args })], { input: 'text' }) } });
  const { run_dir: runDir } = ok(dir, ['start', 'add a dark mode']);
  assert.equal(state(dir, runDir).steps[0].args, args);
  assert.equal(ok(dir, ['next', runDir]).step.args, 'add a dark mode|add a dark mode|new-add-a-dark-mode');
  ok(dir, ['done', runDir, 'draft']);
  writeFile(join(dir, runDir), 'ticket.json', JSON.stringify({ id: 'ENG-7', url: 'https://linear.app/t/issue/ENG-7' }));
  assert.equal(ok(dir, ['next', runDir]).step.args, 'https://linear.app/t/issue/ENG-7|https://linear.app/t/issue/ENG-7|ENG-7');
  ok(dir, ['done', runDir, 'create']);
  writeFile(join(dir, runDir), 'ticket.json', JSON.stringify({ id: 9 }));
  assert.equal(ok(dir, ['next', runDir]).step.args, '9|9|9');
});

test('when runtime: skipped when the project has no running app', (t) => {
  const workflows = { dev: wf([step('impl'), step('e2e', { when: 'runtime' }), step('report')]) };
  const none = makeProject(t, { workflows });
  const started = ok(none, ['start', '12']);
  assert.deepEqual(started.steps, ['impl:pending', 'e2e:skipped', 'report:pending']);
  ok(none, ['done', started.run_dir, 'impl']);
  assert.equal(ok(none, ['next', started.run_dir]).step.id, 'report');
  refused(none, ['done', started.run_dir, 'e2e'], /step "e2e" is skipped, not pending/);

  const browser = makeProject(t, { config: { runtime: { kind: 'browser' } }, workflows });
  assert.deepEqual(ok(browser, ['start', '12']).steps, ['impl:pending', 'e2e:pending', 'report:pending']);
});

test('status: where the run is', (t) => {
  const dir = makeProject(t, { workflows: { dev: loopWorkflow() } });
  const { run_dir: runDir } = ok(dir, ['start', 'ABC-3']);
  ok(dir, ['done', runDir, 'impl']);
  verdict(dir, runDir, 'check', 'fail');
  const status = ok(dir, ['status', runDir]);
  assert.equal(status.ticket, 'ABC-3');
  assert.equal(status.base, 'main');
  assert.equal(status.workflow, 'dev');
  assert.equal(status.awaiting, null);
  assert.deepEqual(status.loops, ['quality: 0/2']);
  assert.deepEqual(status.steps.map((s) => [s.id, s.status, s.runs, s.verdict]), [
    ['impl', 'done', 1, null],
    ['check', 'done', 1, 'fail'],
    ['fix', 'pending', 0, null],
    ['report', 'pending', 0, null],
  ]);
  assert.equal(status.steps[1].report, 'reports/check.1.md');
});

test('map: off, not installed, no map yet, up to date', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a'), { id: 'b', skill: 'x' }, { id: 'c', skill: 'x', map: true }]) } });
  const { run_dir: runDir } = ok(dir, ['start', '12']);
  assert.equal(ok(dir, ['next', runDir]).step.map, MAP_OFF);
  ok(dir, ['done', runDir, 'a']);

  assert.match(ok(dir, ['next', runDir]).step.map, /^No code map: Graphify is not installed/);

  const bin = fakeBin(t, { graphify: 'echo "$*" >> "$(dirname "$0")/calls.log"' });
  const env = { PATH: `${bin}:${NO_GRAPHIFY}` };
  assert.match(ok(dir, ['next', runDir], { env }).step.map, /^No code map yet/);

  writeFile(dir, 'graphify-out/graph.json', '{}');
  assert.match(ok(dir, ['next', runDir], { env }).step.map, new RegExp(`^Code map ${join(dir, 'graphify-out', 'graph.json')}: updated to the code on disk`));
  assert.equal(readFileSync(join(bin, 'calls.log'), 'utf8'), 'update .\n');
  ok(dir, ['done', runDir, 'b']);
  assert.match(ok(dir, ['next', runDir], { env }).step.map, /^Code map /);
});

test('map: refreshed in the ticket worktree', (t) => {
  const dir = makeProject(t, { config: { worktree: { enabled: true } }, workflows: { dev: wf([{ id: 'a', skill: 'x' }]) } });
  writeFile(dir, 'graphify-out/graph.json', '{}');
  const bin = fakeBin(t, { graphify: 'echo "$PWD" >> "$(dirname "$0")/calls.log"' });
  const { run_dir: runDir, worktree } = ok(dir, ['start', '12']);
  const next = ok(dir, ['next', runDir], { env: { PATH: `${bin}:${NO_GRAPHIFY}` } });
  assert.match(next.step.map, new RegExp(`^Code map ${join(worktree.path, 'graphify-out', 'graph.json')}: copied from the main checkout`));
  assert.equal(readFileSync(join(bin, 'calls.log'), 'utf8'), `${worktree.path}\n`);
});
