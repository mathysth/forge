import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO, makeProject, runScript, writeFile } from '../helpers.mjs';
import {
  deleteWorkflow, inputOf, listPresets, listWorkflows, pickWorkflow, resolveFolder, ruleTargetErrors,
  saveWorkflow, validateWorkflow, workflowFile, workflowHome,
} from '../../plugin/scripts/lib/workflow.mjs';

const wf = (steps, extra = {}) => ({ version: 2, steps, ...extra });
const step = (id, extra = {}) => ({ id, skill: 'x', ...extra });
const errorsOf = (extra) => validateWorkflow(wf([step('a', extra)]));
const has = (errors, pattern) => assert.ok(errors.some((e) => pattern.test(e)), `no error matching ${pattern} in ${JSON.stringify(errors)}`);

const loopWorkflow = (loop, steps = [step('impl'), step('check', { verdict: true }), step('fix')]) => wf(steps, { loops: [loop] });

test('validateWorkflow: a minimal workflow is valid', () => {
  assert.deepEqual(validateWorkflow(wf([step('a')])), []);
});

test('validateWorkflow: not an object', () => {
  assert.deepEqual(validateWorkflow(null), ['workflow must be a JSON object']);
  assert.deepEqual(validateWorkflow('x'), ['workflow must be a JSON object']);
});

test('validateWorkflow: version must be 2', () => {
  has(validateWorkflow({ version: 1, steps: [step('a')] }), /^version must be 2$/);
  has(validateWorkflow({ steps: [step('a')] }), /^version must be 2$/);
});

test('validateWorkflow: input', () => {
  for (const input of ['ticket', 'merge-request', 'text']) assert.deepEqual(validateWorkflow(wf([step('a')], { input })), []);
  has(validateWorkflow(wf([step('a')], { input: 'issue' })), /^input must be ticket \| merge-request \| text$/);
});

test('validateWorkflow: top-level notes and path', () => {
  has(validateWorkflow(wf([step('a')], { notes: 3 })), /^notes must be text$/);
  has(validateWorkflow(wf([step('a')], { path: 3 })), /^path must be the folder of a repository$/);
  assert.deepEqual(validateWorkflow(wf([step('a')], { notes: 'n', path: '../b' })), []);
});

test('validateWorkflow: steps must be a non-empty array', () => {
  has(validateWorkflow({ version: 2 }), /^steps must be a non-empty array$/);
  has(validateWorkflow({ version: 2, steps: [] }), /^steps must be a non-empty array$/);
  has(validateWorkflow({ version: 2, steps: {} }), /^steps must be a non-empty array$/);
});

test('validateWorkflow: step must be an object', () => {
  has(validateWorkflow(wf([null])), /^steps\[0\] must be an object$/);
});

test('validateWorkflow: step ids', () => {
  has(errorsOf({ id: 'Bad' }), /^steps\[0\] \(Bad\)\.id must be lowercase letters, digits or hyphens$/);
  has(validateWorkflow(wf([{ skill: 'x' }])), /^steps\[0\]\.id must be/);
  has(errorsOf({ id: '1a' }), /\.id must be lowercase/);
  has(validateWorkflow(wf([step('a'), step('a')])), /^steps\[1\] \(a\)\.id "a" is used twice$/);
  assert.deepEqual(validateWorkflow(wf([step('a-1'), step('b2')])), []);
});

test('validateWorkflow: skill is required', () => {
  has(validateWorkflow(wf([{ id: 'a' }])), /^steps\[0\] \(a\)\.skill is required/);
  has(errorsOf({ skill: 4 }), /\.skill is required/);
});

test('validateWorkflow: context, stop, when', () => {
  for (const context of ['main', 'fresh']) assert.deepEqual(errorsOf({ context }), []);
  has(errorsOf({ context: 'new' }), /\.context must be main \| fresh$/);
  for (const stop of ['never', 'if-questions', 'always']) assert.deepEqual(errorsOf({ stop }), []);
  has(errorsOf({ stop: 'sometimes' }), /\.stop must be never \| if-questions \| always$/);
  for (const when of ['always', 'runtime']) assert.deepEqual(errorsOf({ when }), []);
  has(errorsOf({ when: 'later' }), /\.when must be always \| runtime$/);
});

test('validateWorkflow: model aliases and claude-* ids', () => {
  for (const model of ['haiku', 'sonnet', 'opus', 'fable', 'claude-opus-5-5', 'claude-3.5-sonnet']) assert.deepEqual(errorsOf({ model }), [], model);
  for (const model of ['gpt-4', 'Claude-opus', 'claude-', 'claude_opus', 'OPUS']) has(errorsOf({ model }), /\.model must be haiku \| sonnet \| opus \| fable or a full model id \(claude-…\)$/);
});

test('validateWorkflow: effort', () => {
  for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) assert.deepEqual(errorsOf({ effort }), []);
  has(errorsOf({ effort: 'extreme' }), /\.effort must be low \| medium \| high \| xhigh \| max$/);
});

test('validateWorkflow: verdict and map must be booleans', () => {
  assert.deepEqual(errorsOf({ verdict: true, map: false }), []);
  has(errorsOf({ verdict: 'yes' }), /\.verdict must be true or false$/);
  has(errorsOf({ map: 'off' }), /\.map must be true or false$/);
});

test('validateWorkflow: outputs and step notes', () => {
  assert.deepEqual(errorsOf({ outputs: ['plan.md', 'contract.json'], notes: 'n' }), []);
  has(errorsOf({ outputs: 'plan.md' }), /\.outputs must be a list of paths$/);
  has(errorsOf({ outputs: ['plan.md', 3] }), /\.outputs must be a list of paths$/);
  has(errorsOf({ notes: ['n'] }), /\.notes must be text$/);
});

test('validateWorkflow: rules', () => {
  assert.deepEqual(errorsOf({ rules: [{ if: 'the ticket is a bug', then: 'stop' }, { if: 'backend', then: 'switch', workflow: 'back', ask: false }] }), []);
  has(errorsOf({ rules: 'x' }), /\.rules must be a list$/);
  has(errorsOf({ rules: [{ then: 'stop' }] }), /\.rules\[0\]\.if must describe the situation in words$/);
  has(errorsOf({ rules: [{ if: '  ', then: 'stop' }] }), /\.rules\[0\]\.if must describe/);
  has(errorsOf({ rules: [null] }), /\.rules\[0\]\.if must describe/);
  has(errorsOf({ rules: [null] }), /\.rules\[0\]\.then must be switch \| stop$/);
  has(errorsOf({ rules: [{ if: 'x', then: 'jump' }] }), /\.rules\[0\]\.then must be switch \| stop$/);
  has(errorsOf({ rules: [{ if: 'x', then: 'switch' }] }), /\.rules\[0\]\.workflow must name the workflow to switch to$/);
  has(errorsOf({ rules: [{ if: 'x', then: 'switch', workflow: 'Bad Name' }] }), /\.workflow must name/);
  has(errorsOf({ rules: [{ if: 'x', then: 'stop', ask: 'no' }] }), /\.rules\[0\]\.ask must be true or false$/);
});

test('validateWorkflow: placeholders in args', () => {
  assert.deepEqual(errorsOf({ args: '{input} {failed_reports} {ticket_ref} {ticket_id} {run_dir} {base} {project_root}' }), []);
  has(errorsOf({ args: '{run_dir} {branch}' }), /\.args uses unknown placeholder \{branch\} \(allowed: \{input\}/);
  assert.equal(errorsOf({ args: '{a} {b}' }).length, 2);
});

test('validateWorkflow: loops must be an array', () => {
  has(validateWorkflow(wf([step('a')], { loops: {} })), /^loops must be an array$/);
});

test('validateWorkflow: a valid loop', () => {
  assert.deepEqual(validateWorkflow(loopWorkflow({ id: 'quality', checks: ['check'], fix: 'fix', max: 2 })), []);
});

test('validateWorkflow: loop id, checks and fix', () => {
  has(validateWorkflow(loopWorkflow({ checks: ['check'], fix: 'fix', max: 2 })), /^loops\[0\]\.id is required$/);
  has(validateWorkflow(loopWorkflow({ id: 'l', checks: [], fix: 'fix', max: 2 })), /^loops\[0\] \(l\)\.checks must list at least one step id$/);
  has(validateWorkflow(loopWorkflow({ id: 'l', fix: 'fix', max: 2 })), /\.checks must list at least one step id$/);
  has(validateWorkflow(loopWorkflow({ id: 'l', checks: ['check'], fix: 'nope', max: 2 })), /^loops\[0\] \(l\)\.fix must be the id of an existing step$/);
  has(validateWorkflow(loopWorkflow({ id: 'l', checks: ['ghost'], fix: 'fix', max: 2 })), /\.checks: "ghost" is not a step id$/);
});

test('validateWorkflow: loop max between 1 and 5', () => {
  for (const max of [1, 5]) assert.deepEqual(validateWorkflow(loopWorkflow({ id: 'l', checks: ['check'], fix: 'fix', max })), []);
  for (const max of [0, 6, 2.5, '2', undefined]) has(validateWorkflow(loopWorkflow({ id: 'l', checks: ['check'], fix: 'fix', max })), /\.max must be an integer between 1 and 5$/);
});

test('validateWorkflow: loop checks must be verdict steps placed before the fix', () => {
  has(validateWorkflow(loopWorkflow({ id: 'l', checks: ['impl'], fix: 'fix', max: 2 })), /\.checks: "impl" must have "verdict": true to be looped on$/);
  const late = loopWorkflow({ id: 'l', checks: ['check'], fix: 'fix', max: 2 }, [step('impl'), step('fix'), step('check', { verdict: true })]);
  has(validateWorkflow(late), /\.checks: "check" must come before its fix step "fix"$/);
});

test('validateWorkflow: the fix step is not a verdict and belongs to one loop', () => {
  const steps = [step('check', { verdict: true }), step('other', { verdict: true }), step('fix')];
  const twice = wf(steps, { loops: [{ id: 'a', checks: ['check'], fix: 'fix', max: 1 }, { id: 'b', checks: ['other'], fix: 'fix', max: 1 }] });
  has(validateWorkflow(twice), /^loops\[1\] \(b\)\.fix "fix" is already the fix step of loop a$/);
  const verdictFix = loopWorkflow({ id: 'l', checks: ['check'], fix: 'other', max: 1 }, [step('check', { verdict: true }), step('other', { verdict: true })]);
  has(validateWorkflow(verdictFix), /\.fix "other" cannot be a verdict step$/);
});

test('inputOf: merge requests', () => {
  for (const ref of ['!12', ' !12 ', 'https://gitlab.com/g/p/-/merge_requests/34', 'https://github.com/o/r/pull/5', 'https://github.com/o/r/pull/5/files']) {
    assert.equal(inputOf(ref), 'merge-request', ref);
  }
});

test('inputOf: descriptions in words', () => {
  assert.equal(inputOf('add a dark mode to settings'), 'text');
  assert.equal(inputOf('fix !12 please'), 'text');
});

test('inputOf: tickets', () => {
  for (const ref of ['12', '#12', 'ABC-12', 'https://gitlab.com/g/p/-/issues/7', 'tickets/login.md', '!12a', 'https://example.com/a b']) {
    assert.equal(inputOf(ref), 'ticket', ref);
  }
  assert.equal(inputOf(12), 'ticket');
});

test('pickWorkflow: no workflow at all', (t) => {
  const dir = makeProject(t);
  assert.match(pickWorkflow(dir, {}, { ref: '12' }).error, /no workflow yet/);
});

test('pickWorkflow: by name, whatever its input', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]), mr: wf([step('a')], { input: 'merge-request' }) } });
  assert.equal(pickWorkflow(dir, {}, { name: 'mr', ref: '12' }).name, 'mr');
  const missing = pickWorkflow(dir, {}, { name: 'nope', ref: '12' });
  assert.equal(missing.error, 'no workflow named "nope". Available: dev, mr');
});

test('pickWorkflow: the only one fitting the input', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]), mr: wf([step('a')], { input: 'merge-request' }), idea: wf([step('a')], { input: 'text' }) } });
  assert.equal(pickWorkflow(dir, {}, { ref: '12' }).name, 'dev');
  assert.equal(pickWorkflow(dir, {}, { ref: '!3' }).name, 'mr');
  assert.equal(pickWorkflow(dir, {}, { ref: 'a new idea' }).name, 'idea');
  const picked = pickWorkflow(dir, {}, { ref: '12' });
  assert.equal(picked.workflow.version, 2);
  assert.ok(picked.path.endsWith(join('.forge', 'workflows', 'dev.json')));
});

test('pickWorkflow: none fitting', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]) } });
  assert.equal(pickWorkflow(dir, {}, { ref: '!3' }).error, 'no workflow starts from a merge-request. Available: dev. Pass --workflow <name>.');
});

test('pickWorkflow: several fitting, the default wins, else an error', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]), full: wf([step('a')], { input: 'ticket' }) } });
  assert.equal(pickWorkflow(dir, { workflows: { default: 'full' } }, { ref: '12' }).name, 'full');
  assert.match(pickWorkflow(dir, {}, { ref: '12' }).error, /^several workflows start from a ticket: dev, full\. Pass --workflow <name>/);
  assert.match(pickWorkflow(dir, { workflows: { default: 'mr' } }, { ref: '12' }).error, /several workflows/);
});

test('resolveFolder and workflowHome', () => {
  const root = resolve('/srv/front');
  assert.equal(resolveFolder(root, '../backend'), resolve('/srv/backend'));
  assert.equal(resolveFolder(root, '/opt/repo'), resolve('/opt/repo'));
  assert.equal(resolveFolder(root, '~/code/api'), join(homedir(), 'code', 'api'));
  assert.equal(resolveFolder(root, '~'), homedir());
  assert.equal(resolveFolder(root, '~other/x'), join(root, '~other', 'x'));
  assert.equal(workflowHome(root, { path: ' ../backend ' }), resolve('/srv/backend'));
  assert.equal(workflowHome(root, { path: '  ' }), root);
  assert.equal(workflowHome(root, {}), root);
  assert.equal(workflowHome(root, undefined), root);
});

test('ruleTargetErrors: nothing to check without a root', () => {
  assert.deepEqual(ruleTargetErrors(wf([step('a', { rules: [{ if: 'x', then: 'switch', workflow: 'nope' }] })]), 'dev'), []);
});

test('ruleTargetErrors: switch targets', (t) => {
  const dir = makeProject(t, { workflows: { back: wf([step('a')]) } });
  const rules = (workflow) => wf([step('a', { rules: [{ if: 'x', then: 'switch', workflow }, { if: 'y', then: 'stop' }] })]);
  assert.deepEqual(ruleTargetErrors(rules('back'), 'dev', dir), []);
  assert.deepEqual(ruleTargetErrors(rules('dev'), 'dev', dir), ['step a: a rule switches to this same workflow']);
  assert.deepEqual(ruleTargetErrors(rules('ghost'), 'dev', dir), ['step a: a rule switches to "ghost", which does not exist']);
});

test('ruleTargetErrors: a path where forge is not installed', (t) => {
  const dir = makeProject(t);
  const other = makeProject(t, { config: null });
  const installed = makeProject(t);
  assert.deepEqual(ruleTargetErrors(wf([step('a')], { path: other }), 'dev', dir), [`its path is ${other}, where forge is not installed: run forge install there`]);
  assert.deepEqual(ruleTargetErrors(wf([step('a')], { path: installed }), 'dev', dir), []);
});

test('listWorkflows: sorted, ignores bad JSON, bad names and other files', (t) => {
  const dir = makeProject(t, { workflows: { zeta: wf([step('a')]), alpha: wf([step('b')]) } });
  writeFile(dir, '.forge/workflows/broken.json', '{ not json');
  writeFile(dir, '.forge/workflows/Bad_Name.json', JSON.stringify(wf([step('a')])));
  writeFile(dir, '.forge/workflows/notes.txt', 'x');
  assert.deepEqual(listWorkflows(dir).map((w) => w.name), ['alpha', 'zeta']);
  assert.equal(listWorkflows(dir)[0].workflow.steps[0].id, 'b');
});

test('listWorkflows: no folder', (t) => {
  assert.deepEqual(listWorkflows(makeProject(t)), []);
});

test('saveWorkflow and deleteWorkflow', (t) => {
  const dir = makeProject(t);
  const path = saveWorkflow(dir, 'dev', wf([step('a')]));
  assert.equal(path, join(dir, '.forge', 'workflows', 'dev.json'));
  assert.ok(readFileSync(path, 'utf8').endsWith('}\n'));
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), wf([step('a')]));
  assert.throws(() => saveWorkflow(dir, 'Bad Name', wf([step('a')])), /invalid workflow name "Bad Name"/);
  assert.throws(() => deleteWorkflow(dir, 'nope'), /no workflow named "nope"/);
  deleteWorkflow(dir, 'dev');
  assert.equal(existsSync(path), false);
});

test('workflowFile rejects bad names', () => {
  assert.throws(() => workflowFile('/x', ''), /invalid workflow name/);
  assert.throws(() => workflowFile('/x', '../evil'), /invalid workflow name/);
  assert.throws(() => workflowFile('/x', 'a'.repeat(41)), /invalid workflow name/);
  assert.equal(workflowFile('/x', 'a'.repeat(40)), join('/x', '.forge', 'workflows', `${'a'.repeat(40)}.json`));
});

test('every shipped template validates', () => {
  const dir = join(REPO, 'plugin', 'templates', 'workflows');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.deepEqual(validateWorkflow(JSON.parse(readFileSync(join(dir, file), 'utf8'))), [], file);
  }
});

test('listPresets: one per template, with a name and a description', () => {
  const presets = listPresets();
  const files = readdirSync(join(REPO, 'plugin', 'templates', 'workflows')).filter((f) => f.endsWith('.json'));
  assert.deepEqual(presets.map((p) => p.id).sort(), files.map((f) => f.replace(/\.json$/, '')).sort());
  for (const preset of presets) {
    assert.ok(preset.name);
    assert.equal(typeof preset.description, 'string');
    assert.equal(preset.workflow.version, 2);
  }
});

test('CLI list: input, default and step ids', (t) => {
  const dir = makeProject(t, {
    config: { workflows: { default: 'dev' } },
    workflows: { dev: wf([step('a'), step('b')], { name: 'Dev chain' }), mr: wf([step('c')], { input: 'merge-request' }) },
  });
  const res = runScript('workflow.mjs', ['list'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json, [
    { name: 'dev', title: 'Dev chain', input: 'ticket', default: true, steps: ['a', 'b'] },
    { name: 'mr', title: 'mr', input: 'merge-request', default: false, steps: ['c'] },
  ]);
});

test('CLI needs a forge project', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-none-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const res = runScript('workflow.mjs', ['list'], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /no \.forge\/config\.json found/);
});

test('CLI check: all workflows, one by name, a file', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]), back: wf([step('b')]) } });
  const all = runScript('workflow.mjs', ['check'], { cwd: dir });
  assert.equal(all.code, 0, all.stderr);
  assert.equal(all.stdout, 'workflow ok: back\nworkflow ok: dev\n');

  const one = runScript('workflow.mjs', ['check', 'dev'], { cwd: dir });
  assert.equal(one.code, 0);
  assert.equal(one.stdout, 'workflow ok: dev\n');

  assert.match(runScript('workflow.mjs', ['check', 'ghost'], { cwd: dir }).stderr, /no workflow named "ghost"/);

  const file = join(dir, 'candidate.json');
  writeFileSync(file, JSON.stringify(wf([step('a', { context: 'nowhere' })])));
  const bad = runScript('workflow.mjs', ['check', file], { cwd: dir });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /workflow .*candidate\.json invalid:\n- steps\[0\] \(a\)\.context must be main \| fresh/);
});

test('CLI check: invalid workflow and missing switch target exit 1', (t) => {
  const dir = makeProject(t, {
    workflows: {
      dev: wf([step('a', { rules: [{ if: 'x', then: 'switch', workflow: 'ghost' }] })]),
      ok: wf([step('a')]),
    },
  });
  const res = runScript('workflow.mjs', ['check'], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /workflow dev invalid:\n- step a: a rule switches to "ghost", which does not exist/);
  assert.match(res.stdout, /workflow ok: ok/);
});

test('CLI check: no workflow yet, and a file that is not JSON', (t) => {
  const dir = makeProject(t);
  assert.match(runScript('workflow.mjs', ['check'], { cwd: dir }).stderr, /no workflow yet/);
  writeFile(dir, 'bad.json', '{');
  const res = runScript('workflow.mjs', ['check', join(dir, 'bad.json')], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /not valid JSON/);
});

test('CLI save: from a file and from stdin', (t) => {
  const dir = makeProject(t);
  writeFile(dir, 'wf.json', JSON.stringify(wf([step('a')])));
  const fromFile = runScript('workflow.mjs', ['save', 'dev', 'wf.json'], { cwd: dir });
  assert.equal(fromFile.code, 0, fromFile.stderr);
  assert.equal(fromFile.stdout, `saved ${join(dir, '.forge', 'workflows', 'dev.json')}\n`);

  const fromStdin = runScript('workflow.mjs', ['save', 'mr', '-'], { cwd: dir, input: JSON.stringify(wf([step('b')], { input: 'merge-request' })) });
  assert.equal(fromStdin.code, 0, fromStdin.stderr);
  assert.deepEqual(listWorkflows(dir).map((w) => w.name), ['dev', 'mr']);
});

test('CLI save: refuses invalid workflows, bad names and missing arguments', (t) => {
  const dir = makeProject(t);
  const invalid = runScript('workflow.mjs', ['save', 'dev', '-'], { cwd: dir, input: JSON.stringify({ version: 1, steps: [] }) });
  assert.equal(invalid.code, 1);
  assert.match(invalid.stderr, /workflow invalid, not saved:\n- version must be 2\n- steps must be a non-empty array/);
  assert.equal(existsSync(join(dir, '.forge', 'workflows', 'dev.json')), false);

  assert.match(runScript('workflow.mjs', ['save', 'Bad', '-'], { cwd: dir, input: '{}' }).stderr, /invalid name "Bad"/);
  assert.match(runScript('workflow.mjs', ['save', 'dev'], { cwd: dir }).stderr, /usage: workflow\.mjs save/);
  assert.match(runScript('workflow.mjs', ['save', 'dev', '-'], { cwd: dir, input: 'nope' }).stderr, /not valid JSON/);
});

test('CLI delete', (t) => {
  const dir = makeProject(t, { workflows: { dev: wf([step('a')]) } });
  const res = runScript('workflow.mjs', ['delete', 'dev'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout, 'deleted dev\n');
  assert.equal(existsSync(join(dir, '.forge', 'workflows', 'dev.json')), false);
  const again = runScript('workflow.mjs', ['delete', 'dev'], { cwd: dir });
  assert.equal(again.code, 1);
  assert.match(again.stderr, /no workflow named "dev"/);
});

test('CLI presets: id, name, description and step ids', () => {
  const res = runScript('workflow.mjs', ['presets'], { cwd: tmpdir() });
  assert.equal(res.code, 0, res.stderr);
  const full = res.json.find((p) => p.id === 'full');
  assert.ok(full);
  assert.equal(full.name, 'Full forge chain');
  assert.ok(full.steps.includes('intake'));
  assert.equal(full.workflow, undefined);
  assert.equal(res.json.length, listPresets().length);
});

test('CLI unknown command prints usage', (t) => {
  const res = runScript('workflow.mjs', ['frobnicate'], { cwd: makeProject(t) });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /^usage: workflow\.mjs list/);
});
