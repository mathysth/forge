import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO, makeProject, writeFile } from '../helpers.mjs';
import { detect } from '../../cli/detect.mjs';

// cli/install.mjs (prompts), forge ui (Docker), forge update and forge doctor (claude CLI) are not run here.

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
const plain = (s) => s.replace(/\x1b\[\d+m/g, '');

function forge(t, args, cwd) {
  const res = spawnSync(process.execPath, [join(REPO, 'bin', 'forge.mjs'), ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: tempDir(t) } });
  return { code: res.status, stdout: plain(res.stdout), stderr: res.stderr };
}

test('detect: a bare folder gets the file tracker, main and no checks', (t) => {
  const dir = tempDir(t);
  assert.deepEqual(detect(dir), { tracker: 'file', remote: '', repoPath: '', base: 'main', url: '', onEdit: [], verify: [], envFiles: [] });
});

test('detect: the tracker and the repository come from the origin remote', (t) => {
  const cases = [
    ['git@gitlab.example.com:group/sub/project.git', 'gitlab', 'group/sub/project'],
    ['git@github.com:owner/repo.git', 'github', 'owner/repo'],
    ['ssh://git@bitbucket.org/team/repo.git', 'file'],
  ];
  for (const [remote, tracker, repoPath] of cases) {
    const dir = makeProject(t, { config: null });
    git(dir, 'remote', 'add', 'origin', remote);
    const found = detect(dir);
    assert.equal(found.tracker, tracker, remote);
    assert.equal(found.remote, remote);
    if (repoPath) assert.equal(found.repoPath, repoPath, remote);
  }
});

test('detect: repoPath of an https remote', (t) => {
  const dir = makeProject(t, { config: null });
  git(dir, 'remote', 'add', 'origin', 'https://github.com/owner/repo.git');
  assert.equal(detect(dir).repoPath, 'owner/repo');
});

test('detect: the base branch is origin/HEAD, else develop, main or master', (t) => {
  const dir = makeProject(t, { config: null });
  assert.equal(detect(dir).base, 'main');
  git(dir, 'branch', 'develop');
  assert.equal(detect(dir).base, 'develop');
  const master = makeProject(t, { config: null });
  git(master, 'branch', '-m', 'main', 'master');
  assert.equal(detect(master).base, 'master');
  const other = makeProject(t, { config: null });
  git(other, 'branch', '-m', 'main', 'trunk');
  assert.equal(detect(other).base, 'main');
  git(other, 'update-ref', 'refs/remotes/origin/trunk', 'HEAD');
  git(other, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  assert.equal(detect(other).base, 'trunk');
});

test('detect: lint, format and type checks from package.json', (t) => {
  const dir = tempDir(t);
  writeFile(dir, 'package.json', JSON.stringify({ dependencies: { vite: '5' }, devDependencies: { eslint: '9', prettier: '3', typescript: '5', 'vue-tsc': '2' } }));
  writeFile(dir, 'tsconfig.json', '{}');
  writeFile(dir, 'tsconfig.app.json', '{}');
  const found = detect(dir);
  assert.deepEqual(found.onEdit.map((c) => c.run), ['npx eslint {file}', 'npx prettier --check {file}']);
  assert.ok(new RegExp(found.onEdit[0].match).test('src/App.vue'));
  assert.ok(!new RegExp(found.onEdit[0].match).test('README.md'));
  assert.deepEqual(found.verify, [
    { name: 'typecheck', run: 'npx tsc --noEmit -p tsconfig.app.json' },
    { name: 'vue-typecheck', run: 'npx vue-tsc --noEmit' },
  ]);
  assert.equal(found.url, 'http://localhost:5173');
});

test('detect: typescript without a tsconfig gives no typecheck', (t) => {
  const dir = tempDir(t);
  writeFile(dir, 'package.json', JSON.stringify({ devDependencies: { typescript: '5' } }));
  assert.deepEqual(detect(dir).verify, []);
});

test('detect: PHP checks from composer.json', (t) => {
  const dir = tempDir(t);
  writeFile(dir, 'composer.json', JSON.stringify({ require: { 'laravel/framework': '11' }, 'require-dev': { 'friendsofphp/php-cs-fixer': '3', 'phpstan/phpstan': '1' } }));
  const found = detect(dir);
  assert.deepEqual(found.onEdit, [{ match: '\\.php$', run: 'vendor/bin/php-cs-fixer fix --dry-run --diff {file}', timeout: 60 }]);
  assert.deepEqual(found.verify, [{ name: 'phpstan', run: 'vendor/bin/phpstan analyse --no-progress' }]);
});

test('detect: dev server URL from the framework, env files a worktree needs', (t) => {
  const angular = tempDir(t);
  writeFile(angular, 'angular.json', '{}');
  writeFile(angular, 'package.json', JSON.stringify({ dependencies: { vite: '5' } }));
  assert.equal(detect(angular).url, 'http://localhost:4200');
  const next = tempDir(t);
  writeFile(next, 'package.json', JSON.stringify({ dependencies: { next: '15' } }));
  writeFile(next, '.env', 'A=1\n');
  writeFile(next, '.env.local', 'B=1\n');
  writeFile(next, '.env.example', 'C=\n');
  const found = detect(next);
  assert.equal(found.url, 'http://localhost:3000');
  assert.deepEqual(found.envFiles, ['.env', '.env.local']);
});

test('detect: an unreadable package.json is ignored', (t) => {
  const dir = tempDir(t);
  writeFile(dir, 'package.json', '{ broken');
  assert.deepEqual(detect(dir).onEdit, []);
});

test('forge: no command or an unknown one prints the help', (t) => {
  const dir = tempDir(t);
  for (const args of [[], ['frobnicate'], ['--help']]) {
    const res = forge(t, args, dir);
    assert.equal(res.code, 0, args.join(' '));
    assert.match(res.stdout, /^forge — project harness for coding agents/);
    for (const command of ['install', 'ui', 'check', 'doctor', 'add', 'update']) assert.match(res.stdout, new RegExp(`forge ${command}\\b`));
  }
});

const WORKFLOW = { version: 2, steps: [{ id: 'plan', skill: 'forge:plan', map: false }] };

test('forge check: a valid project passes, a missing or broken config fails', (t) => {
  const ok = makeProject(t, { workflows: { dev: WORKFLOW } });
  const pass = forge(t, ['check'], ok);
  assert.equal(pass.code, 0, pass.stdout + pass.stderr);
  assert.match(pass.stdout, /✓ config\.json is valid JSON/);

  const missing = forge(t, ['check'], makeProject(t, { config: null }));
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /No \.forge\/config\.json\. Run forge install\./);

  const broken = makeProject(t, { config: null, workflows: { dev: WORKFLOW } });
  writeFile(broken, '.forge/config.json', '{ broken');
  const bad = forge(t, ['check'], broken);
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /✗ config\.json is not valid JSON/);
});

test('forge check: an invalid workflow fails', (t) => {
  const dir = makeProject(t, { workflows: { dev: { version: 1, steps: [] } } });
  assert.equal(forge(t, ['check'], dir).code, 1);
});

test('forge add: installs a shared workflow file under its name', (t) => {
  const dir = makeProject(t);
  const folder = tempDir(t);
  const shared = join(folder, 'review-flow.json');
  writeFile(folder, 'review-flow.json', JSON.stringify({ ...WORKFLOW, steps: [...WORKFLOW.steps, { id: 'lint', skill: 'my-lint', map: false }] }));
  const res = forge(t, ['add', shared], dir);
  assert.equal(res.code, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /✓ workflow review-flow installed in \.forge\/workflows\/review-flow\.json/);
  assert.match(res.stdout, /install them if you don't have them: my-lint/);
  assert.equal(JSON.parse(readFileSync(join(dir, '.forge/workflows/review-flow.json'), 'utf8')).steps.length, 2);
});

test('forge add: --name, the workflow name field and --force on an existing workflow', (t) => {
  const dir = makeProject(t, { workflows: { dev: WORKFLOW } });
  const folder = tempDir(t);
  const shared = join(folder, 'x.json');
  writeFile(folder, 'x.json', JSON.stringify({ ...WORKFLOW, name: 'Dev' }));
  const clash = forge(t, ['add', shared], dir);
  assert.equal(clash.code, 1);
  assert.match(clash.stdout, /A workflow named dev already exists/);
  assert.equal(forge(t, ['add', shared, '--name', 'dev-copy'], dir).code, 0);
  assert.ok(existsSync(join(dir, '.forge/workflows/dev-copy.json')));
  assert.equal(forge(t, ['add', shared, '--force'], dir).code, 0);
});

test('forge add: refuses no project, no file, not JSON, an invalid workflow or name', (t) => {
  const dir = makeProject(t);
  const folder = tempDir(t);
  writeFile(folder, 'text.json', 'not json');
  writeFile(folder, 'bad.json', JSON.stringify({ version: 1, steps: [] }));
  writeFile(folder, 'ok.json', JSON.stringify(WORKFLOW));
  const cases = [
    [['add'], dir, /usage: forge add <file\|url>/],
    [['add', join(folder, 'none.json')], dir, /No file .*none\.json/],
    [['add', join(folder, 'text.json')], dir, /is not a workflow \(not JSON\)/],
    [['add', join(folder, 'bad.json')], dir, /Not installed, the workflow is invalid:\n- version must be 2/],
    [['add', join(folder, 'ok.json'), '--name', 'Has Spaces'], dir, /"has spaces" is not a valid workflow name/],
    [['add', join(folder, 'ok.json')], makeProject(t, { config: null }), /No \.forge\/config\.json\. Run forge install first\./],
  ];
  for (const [args, cwd, message] of cases) {
    const res = forge(t, args, cwd);
    assert.equal(res.code, 1, args.join(' '));
    assert.match(res.stdout, message, args.join(' '));
  }
  assert.ok(!existsSync(join(dir, '.forge/workflows')));
});
