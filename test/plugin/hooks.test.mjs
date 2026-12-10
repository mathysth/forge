import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeProject, runScript, writeFile } from '../helpers.mjs';

// The hooks run from wherever Claude Code is: start them outside the project so only input.cwd counts.
function elsewhere(t) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-hooks-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const hook = (t, name, input) => runScript(`../hooks/${name}`, [], { cwd: elsewhere(t), input: typeof input === 'string' ? input : JSON.stringify(input) });
const bash = (t, cwd, command, extra = {}) => hook(t, 'guard.mjs', { tool_name: 'Bash', tool_input: { command }, cwd, ...extra });
const edit = (t, cwd, file_path, extra = {}) => hook(t, 'guard.mjs', { tool_name: 'Edit', tool_input: { file_path }, cwd, ...extra });

test('guard: git commands from the default git.blocked are refused, even through a shell', (t) => {
  const dir = makeProject(t);
  for (const command of [
    'git push --force origin main',
    'git push -f',
    'git reset --hard HEAD~1',
    'git rebase -i main',
    'npm test && git commit --amend --no-edit',
    'git -C packages/api reset --hard',
    'git --no-pager clean -fdx',
    'git branch -D old',
    'bash -c "git push --force"',
    "eval 'git rebase main'",
    '(git reset --hard)',
  ]) {
    const res = bash(t, dir, command);
    assert.equal(res.code, 2, command);
    assert.match(res.stderr, /forge guard: "git .+" is blocked in this project \(\.forge\/config\.json → git\.blocked\)/, command);
  }
});

test('guard: other git commands and quoted mentions pass', (t) => {
  const dir = makeProject(t);
  for (const command of [
    'git status',
    'git push origin feature',
    'git push --force-with-lease',
    'git reset --soft HEAD~1',
    'git log --grep "reset --hard"',
    "git commit -m 'no rebase needed'",
    'echo rebase',
    'git branch -d merged',
    'git stash push',
  ]) {
    const res = bash(t, dir, command);
    assert.equal(res.code, 0, `${command}\n${res.stderr}`);
  }
});

test('guard: the project list replaces the defaults', (t) => {
  const dir = makeProject(t, { config: { git: { blocked: ['push'] } } });
  assert.equal(bash(t, dir, 'git push origin feature').code, 2);
  assert.equal(bash(t, dir, 'git stash push').code, 0);
  assert.equal(bash(t, dir, 'git reset --hard').code, 0);
});

test('guard: the project is found from input.cwd, also from a subfolder', (t) => {
  const dir = makeProject(t);
  mkdirSync(join(dir, 'src'));
  assert.equal(bash(t, join(dir, 'src'), 'git reset --hard').code, 2);
});

test('guard: projects without .forge/config.json are untouched', (t) => {
  const dir = makeProject(t, { config: null });
  assert.equal(bash(t, dir, 'git push --force').code, 0);
  writeFile(dir, '.forge/runs/1/dev/state.json', '{}');
  assert.equal(edit(t, dir, '.forge/runs/1/dev/state.json').code, 0);
});

test('guard: run files owned by scripts cannot be edited by hand', (t) => {
  const dir = makeProject(t);
  writeFile(dir, '.forge/runs/12/dev/contract.json', '{}');
  writeFile(dir, '.forge/runs/12/dev/ticket.json', '{}');
  const state = edit(t, dir, '.forge/runs/12/dev/state.json');
  assert.equal(state.code, 2);
  assert.match(state.stderr, /state\.json is owned by run\.mjs/);
  const contract = edit(t, dir, join(dir, '.forge/runs/12/dev/contract.json'));
  assert.equal(contract.code, 2);
  assert.match(contract.stderr, /contract\.json is append-only through the script/);
  const ticket = hook(t, 'guard.mjs', { tool_name: 'Write', tool_input: { file_path: '.forge/runs/12/dev/ticket.json' }, cwd: dir });
  assert.equal(ticket.code, 2);
  assert.match(ticket.stderr, /ticket\.json is the fetched source of truth/);
});

test('guard: first writes of contract.json and ticket.json, other run files and source files pass', (t) => {
  const dir = makeProject(t);
  for (const file of ['.forge/runs/12/dev/contract.json', '.forge/runs/12/dev/ticket.json', '.forge/runs/12/dev/progress.md', 'src/app.js', 'state.json']) {
    const res = edit(t, dir, file);
    assert.equal(res.code, 0, `${file}\n${res.stderr}`);
  }
});

test('guard: the runs folder comes from paths.runs', (t) => {
  const dir = makeProject(t, { config: { paths: { runs: 'var/runs' } } });
  assert.equal(edit(t, dir, 'var/runs/1/dev/state.json').code, 2);
  assert.equal(edit(t, dir, '.forge/runs/1/dev/state.json').code, 0);
});

test('guard: in the evaluator, no edit outside the runs folder and no git command that changes the checkout', (t) => {
  const dir = makeProject(t);
  const evaluator = { agent_type: 'forge:evaluator' };
  const outside = edit(t, dir, 'src/app.js', evaluator);
  assert.equal(outside.code, 2);
  assert.match(outside.stderr, /an evaluator only writes its report in the run folder/);
  assert.equal(edit(t, dir, '.forge/runs/12/dev/verify-1.md', evaluator).code, 0);
  const notebook = hook(t, 'guard.mjs', { tool_name: 'NotebookEdit', tool_input: { notebook_path: 'nb.ipynb' }, cwd: dir, agent_type: 'evaluator' });
  assert.equal(notebook.code, 2);
  for (const command of ['git checkout main', 'git stash', 'git add -A', 'git commit -m x']) {
    const res = bash(t, dir, command, evaluator);
    assert.equal(res.code, 2, command);
    assert.match(res.stderr, /an evaluator does not change the checkout/);
  }
  for (const command of ['git diff main...HEAD', 'git log --oneline', 'git show HEAD', 'node --test']) {
    assert.equal(bash(t, dir, command, evaluator).code, 0, command);
  }
  assert.equal(bash(t, dir, 'git checkout main', { agent_type: 'my-evaluator-helper' }).code, 0);
});

test('guard: unrelated tools, empty or invalid input let everything through', (t) => {
  const dir = makeProject(t);
  assert.equal(hook(t, 'guard.mjs', { tool_name: 'Read', tool_input: { file_path: '.forge/runs/1/dev/state.json' }, cwd: dir }).code, 0);
  assert.equal(hook(t, 'guard.mjs', '').code, 0);
  assert.equal(hook(t, 'guard.mjs', 'not json').code, 0);
  assert.equal(hook(t, 'guard.mjs', { tool_name: 'Edit', tool_input: {}, cwd: dir }).code, 0);
});

test('guard: a broken config lets the action through with a note', (t) => {
  const dir = makeProject(t, { config: null });
  writeFile(dir, '.forge/config.json', '{ broken');
  const res = bash(t, dir, 'git push --force');
  assert.equal(res.code, 0);
  assert.match(res.stderr, /forge guard: skipped \(forge: cannot parse/);
});

const editedFile = (t, cwd, file_path) => hook(t, 'check-edited.mjs', { tool_name: 'Edit', tool_input: { file_path }, cwd });

test('check-edited: runs the matching on_edit checks on the edited file and reports failures', (t) => {
  const dir = makeProject(t, { config: { checks: { on_edit: [
    { match: '\\.js$', run: 'echo "lint error in {file}"; exit 1' },
    { match: '\\.js$', run: 'echo "type error" >&2; exit 1' },
    { match: '\\.js$', run: 'true' },
    { match: '\\.php$', run: 'echo php; exit 1' },
  ] } } });
  writeFile(dir, 'src/a.js', 'x\n');
  const res = editedFile(t, dir, 'src/a.js');
  assert.equal(res.code, 2);
  assert.match(res.stderr, /^forge check failed on src\/a\.js\. Fix these before moving on:/);
  assert.match(res.stderr, /\$ echo "lint error in "src\/a\.js""; exit 1\nlint error in src\/a\.js/);
  assert.match(res.stderr, /type error/);
  assert.doesNotMatch(res.stderr, /php/);
});

test('check-edited: checks run from the project root with the path relative to it', (t) => {
  const dir = makeProject(t, { config: { checks: { on_edit: [{ run: 'test -f {file}' }] } } });
  writeFile(dir, 'src/deep/a.js', 'x\n');
  assert.equal(editedFile(t, join(dir, 'src'), 'deep/a.js').code, 0);
  assert.equal(editedFile(t, dir, join(dir, 'src/deep/a.js')).code, 0);
  assert.equal(editedFile(t, dir, 'src/missing.js').code, 2);
});

test('check-edited: passing checks, files without a match and files in .forge stay silent', (t) => {
  const dir = makeProject(t, { config: { checks: { on_edit: [{ match: '\\.ts$', run: 'exit 1' }, { run: 'case {file} in .forge*) exit 1;; esac' }] } } });
  for (const file of ['src/a.js', '.forge/runs/1/dev/progress.md', '.forge/config.json']) {
    const res = editedFile(t, dir, file);
    assert.equal(res.code, 0, file);
    assert.equal(res.stderr, '', file);
  }
  assert.equal(editedFile(t, dir, 'src/a.ts').code, 2);
});

test('check-edited: only the last 40 lines of a failing check come back', (t) => {
  const dir = makeProject(t, { config: { checks: { on_edit: [{ run: 'seq 1 100; exit 1' }] } } });
  const res = editedFile(t, dir, 'a.js');
  assert.equal(res.code, 2);
  assert.match(res.stderr, /^61$/m);
  assert.match(res.stderr, /^100$/m);
  assert.doesNotMatch(res.stderr, /^60$/m);
});

test('check-edited: a check that times out is skipped with a note', (t) => {
  const dir = makeProject(t, { config: { checks: { on_edit: [{ run: 'sleep 3', timeout: 0.3 }] } } });
  const res = editedFile(t, dir, 'a.js');
  assert.equal(res.code, 0);
  assert.match(res.stderr, /forge check: "sleep 3" timed out, skipped/);
});

test('check-edited: nothing happens without a project, a file path or a readable config', (t) => {
  const plain = makeProject(t, { config: null });
  assert.equal(editedFile(t, plain, 'a.js').code, 0);
  const dir = makeProject(t, { config: { checks: { on_edit: [{ run: 'exit 1' }] } } });
  assert.equal(hook(t, 'check-edited.mjs', { tool_name: 'Edit', tool_input: {}, cwd: dir }).code, 0);
  assert.equal(hook(t, 'check-edited.mjs', 'not json').code, 0);
  const broken = makeProject(t, { config: null });
  writeFile(broken, '.forge/config.json', '{ broken');
  const res = editedFile(t, broken, 'a.js');
  assert.equal(res.code, 0);
  assert.match(res.stderr, /forge check: forge: cannot parse/);
});
