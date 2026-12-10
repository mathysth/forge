import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCRIPTS, makeProject, writeFile } from '../helpers.mjs';

const WORKFLOW = { version: 2, steps: [{ id: 'a', skill: 'forge:implement' }] };

function tempDir(t, prefix) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Projects live in their own parent folder, so the "nearby projects" the server finds are only ours.
function workspace(t) {
  const parent = tempDir(t, 'forge-ui-');
  const home = tempDir(t, 'forge-ui-home-');
  const project = (name, { config, ...rest } = {}) => {
    const dir = join(parent, name);
    renameSync(makeProject(t, { config: config === null ? null : { project: { name }, ...config }, ...rest }), dir);
    return dir;
  };
  return { parent, home, project };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function call(port, method, path, { body, headers = {}, host = `127.0.0.1:${port}`, forge = true } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const all = { host, ...headers };
    if (method === 'POST' && forge) all['x-forge'] = '1';
    if (data) all['content-type'] = 'application/json';
    const req = request({ host: '127.0.0.1', port, method, path, headers: all }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => {
        let json;
        try {
          json = JSON.parse(text);
        } catch { /* not JSON */ }
        resolve({ status: res.statusCode, type: res.headers['content-type'], text, json });
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}

async function serve(t, { cwd, home, env = {}, script = join(SCRIPTS, 'ui.mjs') }) {
  const port = await freePort();
  const childEnv = { ...process.env, HOME: home, ...env };
  delete childEnv.FORGE_UI_HOST;
  const child = spawn(process.execPath, [script, '--port', String(port)], { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => reject(new Error(`ui.mjs did not start: ${out}${err}`)), 10000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('http://localhost')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`ui.mjs exited with ${code}: ${err}`));
    });
  });
  return {
    port,
    get: (path, opts) => call(port, 'GET', path, opts),
    post: (path, body, opts) => call(port, 'POST', path, { body, ...opts }),
  };
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function writeRun(dir, ticket = '12', workflow = 'dev', state = {}) {
  const run = join('.forge', 'runs', ticket, workflow);
  writeFile(dir, join(run, 'state.json'), JSON.stringify({
    ticket_ref: `#${ticket}`, ticket_id: ticket, workflow_id: workflow, base: 'main', created_at: '2026-01-01T00:00:00.000Z',
    steps: [{ id: 'a', skill: 'forge:implement', status: 'done' }, { id: 'b', skill: 'forge:verify', status: 'pending' }],
    ...state,
  }));
  writeFile(dir, join(run, 'report.md'), '# report\n');
  writeFile(dir, join(run, 'contract.json'), JSON.stringify({ requirements: [{ id: 'R1' }] }));
  writeFile(dir, join(run, 'reports', 'verify-1.md'), 'verdict: pass\n');
  writeFile(dir, join(run, 'secret.sh'), 'echo no\n');
  return `${ticket}/${workflow}`;
}

// ---------------------------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------------------------

test('ui: refuses a request addressed to another host', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  assert.equal((await srv.get('/api/state', { host: 'evil.example' })).status, 403);
  assert.equal((await srv.get('/api/state', { host: `evil.example:${srv.port}` })).status, 403);
  assert.equal((await srv.get('/api/state', { host: `127.0.0.1:${srv.port + 1}` })).status, 403);
  assert.equal((await srv.post('/api/default', { name: 'x' }, { host: 'evil.example' })).status, 403);
  assert.equal((await srv.get('/api/state', { host: `localhost:${srv.port}` })).status, 200);
  assert.equal((await srv.get('/api/state')).status, 200);
});

test('ui: a POST without X-Forge: 1 is refused and writes nothing', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const res = await srv.post('/api/save', { name: 'dev', workflow: WORKFLOW }, { forge: false });
  assert.equal(res.status, 403);
  assert.match(res.json.error, /X-Forge/);
  assert.equal((await srv.post('/api/save', { name: 'dev', workflow: WORKFLOW }, { forge: false, headers: { 'x-forge': '0' } })).status, 403);
  assert.equal(existsSync(join(dir, '.forge', 'workflows', 'dev.json')), false);
});

test('ui: a POST from a page opened on another project answers 409, on the open one it goes through', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a', { workflows: { dev: WORKFLOW } });
  const other = ws.project('b');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const stale = await srv.post('/api/default', { name: 'dev' }, { headers: { 'x-forge-root': encodeURIComponent(other) } });
  assert.equal(stale.status, 409);
  assert.equal(readJson(join(dir, '.forge', 'config.json')).workflows, undefined);
  const fresh = await srv.post('/api/default', { name: 'dev' }, { headers: { 'x-forge-root': encodeURIComponent(dir) } });
  assert.equal(fresh.status, 200);
  assert.equal(fresh.json.default, 'dev');
});

test('ui: an unknown /api route answers 404 in JSON', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  for (const res of [await srv.get('/api/nope'), await srv.post('/api/nope', {}), await srv.get('/api/state/x')]) {
    assert.equal(res.status, 404);
    assert.match(res.type, /application\/json/);
    assert.equal(res.json.error, 'not found');
  }
});

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

test('ui: GET /api/state lists the workflows, default, skills, presets and nearby projects', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a', { config: { workflows: { default: 'dev' } }, workflows: { dev: WORKFLOW, review: { ...WORKFLOW, input: 'merge-request' } } });
  ws.project('b');
  ws.project('plain', { config: null });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const { status, json } = await srv.get('/api/state');
  assert.equal(status, 200);
  assert.equal(json.root, dir);
  assert.equal(json.default, 'dev');
  assert.deepEqual(json.workflows.map((w) => w.name), ['dev', 'review']);
  assert.deepEqual(json.workflows[0].workflow, WORKFLOW);
  assert.ok(json.skills.some((s) => s.name === 'forge:verify'));
  assert.ok(json.presets.some((p) => p.id === 'minimal'));
  assert.deepEqual(json.folders, ['../b']);
  assert.ok(json.enums.stop.includes('never'));
  assert.ok(Array.isArray(json.models));
});

test('ui: GET /api/config fills in the defaults', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  const { status, json } = await srv.get('/api/config');
  assert.equal(status, 200);
  assert.equal(json.config.project.name, 'a');
  assert.equal(json.config.branch.base, 'main');
  assert.equal(json.defaults.branch.base, 'main');
  assert.deepEqual(json.options.runtime, ['none', 'browser', 'api', 'cli']);
  assert.ok(json.options.via.gitlab.includes('cli'));
});

test('ui: GET /api/principles lists the shipped ones', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  const { status, json } = await srv.get('/api/principles');
  assert.equal(status, 200);
  const solid = json.principles.find((p) => p.name === 'solid');
  assert.equal(solid.origin, 'forge');
  assert.ok(solid.title);
});

test('ui: GET /api/skill and /api/agent read forge\'s own, 404 for unknown names', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  const skill = await srv.get('/api/skill?name=forge:verify');
  assert.equal(skill.status, 200);
  assert.match(skill.json.content, /^---\nname: verify/);
  assert.equal((await srv.get('/api/skill?name=nope')).status, 404);
  assert.equal((await srv.get('/api/skill')).status, 404);
  const agent = await srv.get('/api/agent?name=forge:evaluator');
  assert.equal(agent.status, 200);
  assert.match(agent.json.content, /name: evaluator/);
  assert.equal((await srv.get('/api/agent?name=nope')).status, 404);
});

test('ui: GET /api/host reports names only, from FORGE_HOST_ENV / FORGE_HOST_CLI and HOME/.claude.json', async (t) => {
  const ws = workspace(t);
  writeFile(ws.home, '.claude.json', JSON.stringify({ mcpServers: { gitlab: {} } }));
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home, env: { FORGE_HOST_ENV: 'GITLAB_TOKEN,JIRA_EMAIL', FORGE_HOST_CLI: 'glab' } });
  const { status, json } = await srv.get('/api/host');
  assert.equal(status, 200);
  assert.deepEqual(json.env, ['GITLAB_TOKEN', 'JIRA_EMAIL']);
  assert.deepEqual(json.cli, ['glab']);
  assert.deepEqual(json.mcp, [{ name: 'gitlab', scope: 'user' }]);
});

test('ui: GET /api/dirs lists sub-folders, forge projects first, and 404 for a missing folder', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('b');
  ws.project('a', { config: null });
  ws.project('c');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const { status, json } = await srv.get('/api/dirs');
  assert.equal(status, 200);
  assert.equal(json.path, ws.parent);
  assert.deepEqual(json.dirs, [{ name: 'b', forge: true }, { name: 'c', forge: true }, { name: 'a', forge: false }]);
  const inside = await srv.get(`/api/dirs?path=${encodeURIComponent(dir)}`);
  assert.equal(inside.json.forge, true);
  assert.ok(!inside.json.dirs.some((d) => d.name === '.forge'));
  assert.equal((await srv.get('/api/dirs?path=missing')).status, 404);
});

test('ui: GET /api/runs and /api/run summarize a run and list its files', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const rel = writeRun(dir);
  writeRun(dir, '13', 'dev', { steps: [{ id: 'a', status: 'done', verdict: 'fail' }] });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const runs = await srv.get('/api/runs');
  assert.equal(runs.status, 200);
  const run = runs.json.runs.find((r) => r.dir === rel);
  assert.equal(run.ticket_id, '12');
  assert.equal(run.status, 'in-progress');
  assert.equal(run.archived, false);
  assert.equal(runs.json.runs.find((r) => r.dir === '13/dev').status, 'finished-with-issues');

  const one = await srv.get(`/api/run?dir=${encodeURIComponent(rel)}`);
  assert.equal(one.status, 200);
  assert.equal(one.json.state.ticket_id, '12');
  assert.deepEqual(one.json.files, ['contract.json', 'report.md', 'reports/verify-1.md']);
  assert.deepEqual(one.json.contract, { requirements: [{ id: 'R1' }] });
  assert.equal((await srv.get('/api/run?dir=99/dev')).status, 404);
  assert.equal((await srv.get('/api/run')).status, 404);
  assert.equal((await srv.get('/api/run?dir=..%2F..')).status, 404);
});

test('ui: GET /api/run-file reads a text file of a run and refuses anything outside it', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const rel = writeRun(dir);
  writeFile(dir, '.forge/runs-evil/x/y/state.json', '{}');
  writeFile(dir, '.forge/runs-evil/x/y/leak.md', 'leak\n');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const file = (d, f) => srv.get(`/api/run-file?dir=${encodeURIComponent(d)}&file=${encodeURIComponent(f)}`);
  const ok = await file(rel, 'reports/verify-1.md');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.content, 'verdict: pass\n');
  for (const [d, f] of [
    [rel, '../../../config.json'],
    [rel, '../../../../README.md'],
    [rel, '/etc/hostname'],
    [rel, 'secret.sh'],
    [rel, 'missing.md'],
    [rel, ''],
    ['../../..', 'README.md'],
    ['../runs-evil/x/y', 'leak.md'],
    [`${rel}/../../../..`, 'README.md'],
  ]) {
    const res = await file(d, f);
    assert.equal(res.status, 404, `${d} ${f}`);
    assert.equal(res.json.content, undefined);
  }
});

test('ui: GET /api/learning lists rules and runs', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  writeRun(dir);
  writeFile(dir, '.forge/rules/no-x.md', '---\nid: no-x\nsource: review\n---\n\n# Never do x\n');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const { status, json } = await srv.get('/api/learning');
  assert.equal(status, 200);
  assert.equal(json.enabled, true);
  assert.equal(json.rules_dir, '.forge/rules');
  assert.deepEqual(json.rules.map((r) => [r.file, r.title, r.source]), [['.forge/rules/no-x.md', 'Never do x', 'review']]);
  assert.deepEqual(json.runs.map((r) => r.dir), ['12/dev']);
});

// ---------------------------------------------------------------------------------------------
// Workflows
// ---------------------------------------------------------------------------------------------

test('ui: POST /api/validate returns the errors of a workflow', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  assert.deepEqual((await srv.post('/api/validate', { name: 'dev', workflow: WORKFLOW })).json, { errors: [] });
  const bad = await srv.post('/api/validate', { name: 'dev', workflow: { version: 1, steps: [] } });
  assert.equal(bad.status, 200);
  assert.ok(bad.json.errors.includes('version must be 2'));
  assert.ok(bad.json.errors.includes('steps must be a non-empty array'));
  const target = await srv.post('/api/validate', { name: 'dev', workflow: { ...WORKFLOW, steps: [{ id: 'a', skill: 'x', rules: [{ if: 'big', then: 'switch', workflow: 'nope' }] }] } });
  assert.match(target.json.errors.join('\n'), /"nope", which does not exist/);
});

test('ui: POST /api/save creates a workflow and makes the first one the default', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const res = await srv.post('/api/save', { name: 'dev', workflow: WORKFLOW });
  assert.equal(res.status, 200);
  assert.equal(res.json.path, join(dir, '.forge', 'workflows', 'dev.json'));
  assert.deepEqual(readJson(res.json.path), WORKFLOW);
  assert.equal(res.json.default, 'dev');
  assert.equal(readJson(join(dir, '.forge', 'config.json')).workflows.default, 'dev');

  const second = await srv.post('/api/save', { name: 'other', workflow: WORKFLOW });
  assert.equal(second.json.default, 'dev');
  assert.equal((await srv.post('/api/save', { name: 'other', previous: 'other', workflow: { ...WORKFLOW, notes: 'n' } })).status, 200);
  assert.equal(readJson(join(dir, '.forge', 'workflows', 'other.json')).notes, 'n');
  const taken = await srv.post('/api/save', { name: 'other', workflow: WORKFLOW });
  assert.equal(taken.status, 400);
  assert.match(taken.json.errors[0], /already exists/);
  const clash = await srv.post('/api/save', { name: 'dev', previous: 'other', workflow: WORKFLOW });
  assert.equal(clash.status, 400);
  assert.match(clash.json.errors[0], /already exists/);
});

test('ui: POST /api/save with previous renames, and the default follows', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a', { config: { workflows: { default: 'dev' } }, workflows: { dev: WORKFLOW } });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const res = await srv.post('/api/save', { name: 'build', previous: 'dev', workflow: WORKFLOW });
  assert.equal(res.status, 200);
  assert.equal(existsSync(join(dir, '.forge', 'workflows', 'dev.json')), false);
  assert.equal(existsSync(join(dir, '.forge', 'workflows', 'build.json')), true);
  assert.equal(res.json.default, 'build');
  assert.deepEqual(res.json.workflows.map((w) => w.name), ['build']);
});

test('ui: POST /api/save refuses an invalid workflow or name and writes nothing', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const invalid = await srv.post('/api/save', { name: 'dev', workflow: { version: 2, steps: [{ id: 'A', skill: '' }] } });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.json.errors.length >= 2);
  for (const name of ['Dev', '1dev', '../dev', '', undefined]) {
    const res = await srv.post('/api/save', { name, workflow: WORKFLOW });
    assert.equal(res.status, 400, String(name));
    assert.match(res.json.errors[0], /Workflow file name/);
  }
  assert.equal(existsSync(join(dir, '.forge', 'workflows')), false);
});

test('ui: POST /api/delete removes a workflow and clears the default', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a', { config: { workflows: { default: 'dev' } }, workflows: { dev: WORKFLOW, other: WORKFLOW } });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const res = await srv.post('/api/delete', { name: 'dev' });
  assert.equal(res.status, 200);
  assert.equal(res.json.default, null);
  assert.deepEqual(res.json.workflows.map((w) => w.name), ['other']);
  assert.equal(readJson(join(dir, '.forge', 'config.json')).workflows.default, undefined);
  const missing = await srv.post('/api/delete', { name: 'dev' });
  assert.ok(missing.status >= 400);
  assert.match(missing.json.error, /no workflow named "dev"/);
});

test('ui: POST /api/default sets an existing workflow only', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a', { workflows: { dev: WORKFLOW, other: WORKFLOW } });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const res = await srv.post('/api/default', { name: 'other' });
  assert.equal(res.status, 200);
  assert.equal(res.json.default, 'other');
  assert.equal(readJson(join(dir, '.forge', 'config.json')).workflows.default, 'other');
  assert.equal((await srv.post('/api/default', { name: 'nope' })).status, 400);
});

test('ui: POST /api/copy installs a workflow in another forge project', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const target = ws.project('b');
  ws.project('plain', { config: null });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const copied = join(target, '.forge', 'workflows', 'dev.json');

  const res = await srv.post('/api/copy', { folder: '../b', name: 'dev', workflow: { ...WORKFLOW, path: '../b' } });
  assert.equal(res.status, 200);
  assert.deepEqual(readJson(copied), WORKFLOW, 'a path to the target itself is dropped');

  const again = await srv.post('/api/copy', { folder: target, name: 'dev', workflow: WORKFLOW });
  assert.equal(again.status, 409);
  assert.equal(again.json.exists, true);
  const withPath = { ...WORKFLOW, path: '.' };
  assert.equal((await srv.post('/api/copy', { folder: target, name: 'dev', workflow: withPath, overwrite: true })).status, 200);
  assert.equal(readJson(copied).path, '../a', 'a relative path still points at the same repository');

  assert.equal((await srv.post('/api/copy', { folder: '', name: 'dev', workflow: WORKFLOW })).status, 400);
  assert.equal((await srv.post('/api/copy', { folder: '.', name: 'dev', workflow: WORKFLOW })).status, 400);
  assert.equal((await srv.post('/api/copy', { folder: '../plain', name: 'dev', workflow: WORKFLOW })).status, 400);
  assert.equal((await srv.post('/api/copy', { folder: '../b', name: 'Bad', workflow: WORKFLOW })).status, 400);
  assert.equal((await srv.post('/api/copy', { folder: '../b', name: 'new', workflow: { version: 1 } })).status, 400);
  assert.equal(existsSync(join(target, '.forge', 'workflows', 'new.json')), false);
});

// ---------------------------------------------------------------------------------------------
// Settings, principles, rules
// ---------------------------------------------------------------------------------------------

test('ui: POST /api/config refuses an invalid config and leaves the file alone', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const before = readFileSync(join(dir, '.forge', 'config.json'), 'utf8');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const res = await srv.post('/api/config', { config: { tickets: { source: 'nope' }, branch: { base: ' ' }, runtime: { kind: 'x' } } });
  assert.equal(res.status, 400);
  assert.equal(res.json.errors.length, 3);
  assert.equal((await srv.post('/api/config', { config: [] })).status, 400);
  assert.equal(readFileSync(join(dir, '.forge', 'config.json'), 'utf8'), before);
});

test('ui: POST /api/config writes only what differs from the defaults, plus what the project already set', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const { config } = (await srv.get('/api/config')).json;
  config.branch.base = 'develop';
  config.runtime.kind = 'cli';
  const res = await srv.post('/api/config', { config });
  assert.equal(res.status, 200);
  assert.equal(res.json.config.branch.base, 'develop');
  assert.deepEqual(readJson(join(dir, '.forge', 'config.json')), {
    version: 1,
    project: { name: 'a' },
    tickets: { source: 'file' },
    branch: { base: 'develop' },
    runtime: { kind: 'cli' },
  });
});

test('ui: POST /api/principle and /api/principle-delete manage the project\'s principles', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const text = '---\ntitle: Keep it simple\n---\n\nPrefer the plain solution. Then stop.';
  const res = await srv.post('/api/principle', { name: 'kiss', text, create: true });
  assert.equal(res.status, 200);
  assert.equal(readFileSync(join(dir, '.forge', 'principles', 'kiss.md'), 'utf8'), `${text}\n`);
  const kiss = res.json.principles.find((p) => p.name === 'kiss');
  assert.equal(kiss.origin, 'project');
  assert.equal(kiss.title, 'Keep it simple');

  assert.equal((await srv.post('/api/principle', { name: 'kiss', text, create: true })).status, 400);
  assert.equal((await srv.post('/api/principle', { name: 'kiss', text: 'no title' })).status, 400);
  assert.equal((await srv.post('/api/principle', { name: '../x', text })).status, 400);
  const override = await srv.post('/api/principle', { name: 'solid', text: 'title: Our SOLID\n' });
  assert.equal(override.json.principles.find((p) => p.name === 'solid').overrides, true);

  const deleted = await srv.post('/api/principle-delete', { name: 'solid' });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.principles.find((p) => p.name === 'solid').origin, 'forge', 'the shipped one comes back');
  assert.equal((await srv.post('/api/principle-delete', { name: 'solid' })).status, 404);
  assert.equal((await srv.post('/api/principle-delete', { name: '../../config' })).status, 404);
  assert.equal((await srv.post('/api/principle-delete', { name: 'kiss' })).status, 200);
  assert.equal(existsSync(join(dir, '.forge', 'principles', 'kiss.md')), false);
});

test('ui: POST /api/rule, /api/rule-edit and /api/rule-delete manage the rules folder', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const rel = writeRun(dir);
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const file = join(dir, '.forge', 'rules', 'no-x.md');

  const res = await srv.post('/api/rule', { rule: { id: 'no-x', title: 'Never do x', body: 'Why: it breaks.', evidence: [rel] } });
  assert.equal(res.status, 200);
  assert.equal(res.json.file, '.forge/rules/no-x.md');
  const text = readFileSync(file, 'utf8');
  assert.match(text, /^# Never do x$/m);
  assert.match(text, /^evidence: \.forge\/runs\/12\/dev$/m);
  assert.deepEqual(res.json.rules[0].evidence, [rel]);
  assert.equal((await srv.post('/api/rule', { rule: { id: 'no-x', title: 'Again' } })).status, 400);
  assert.equal((await srv.post('/api/rule', { rule: { id: 'Bad Id', title: 'x' } })).status, 400);
  assert.equal((await srv.post('/api/rule', { rule: { id: 'empty', title: ' ' } })).status, 400);
  assert.equal((await srv.post('/api/rule', {})).status, 400);

  const edit = await srv.post('/api/rule-edit', { file: '.forge/rules/no-x.md', text: '# Never do y' });
  assert.equal(edit.status, 200);
  assert.equal(readFileSync(file, 'utf8'), '# Never do y\n');
  assert.equal((await srv.post('/api/rule-edit', { file: '.forge/rules/no-x.md', text: 'no heading' })).status, 400);
  assert.equal((await srv.post('/api/rule-edit', { file: '.forge/config.json', text: '# x' })).status, 400);
  assert.equal((await srv.post('/api/rule-edit', { file: '.forge/rules/../../README.md', text: '# x' })).status, 400);
  assert.equal(readFileSync(join(dir, 'README.md'), 'utf8'), 'hello\n');

  assert.equal((await srv.post('/api/rule-delete', { file: 'README.md' })).status, 400);
  const deleted = await srv.post('/api/rule-delete', { file: '.forge/rules/no-x.md' });
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.json.rules, []);
  assert.equal((await srv.post('/api/rule-delete', { file: '.forge/rules/no-x.md' })).status, 400);
});

// ---------------------------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------------------------

test('ui: POST /api/run-archive hides a run and brings it back', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const rel = writeRun(dir);
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const marker = join(dir, '.forge', 'runs', rel, '.archived');
  const on = await srv.post('/api/run-archive', { dir: rel, archived: true });
  assert.equal(on.status, 200);
  assert.equal(on.json.run.archived, true);
  assert.equal(existsSync(marker), true);
  const off = await srv.post('/api/run-archive', { dir: rel, archived: false });
  assert.equal(off.json.run.archived, false);
  assert.equal(existsSync(marker), false);
  assert.equal((await srv.post('/api/run-archive', { dir: '../..', archived: true })).status, 404);
  assert.equal(existsSync(join(dir, '.archived')), false);
});

test('ui: POST /api/run-delete removes a run, then its empty ticket folder, and nothing outside the runs', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const rel = writeRun(dir);
  writeRun(dir, '12', 'review');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const runs = join(dir, '.forge', 'runs');
  for (const bad of ['..', '../..', '../../..', '', '12']) {
    assert.equal((await srv.post('/api/run-delete', { dir: bad })).status, 404, bad);
  }
  assert.equal(existsSync(join(dir, '.forge', 'config.json')), true);

  assert.equal((await srv.post('/api/run-delete', { dir: rel })).status, 200);
  assert.equal(existsSync(join(runs, '12', 'dev')), false);
  assert.equal(existsSync(join(runs, '12', 'review')), true);
  assert.equal((await srv.post('/api/run-delete', { dir: '12/review' })).status, 200);
  assert.equal(existsSync(join(runs, '12')), false);
  assert.equal(existsSync(runs), true);
});

// ---------------------------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------------------------

test('ui: GET /api/projects lists the open project and the forge projects next to it', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const b = ws.project('b');
  ws.project('plain', { config: null });
  const srv = await serve(t, { cwd: dir, home: ws.home });
  const { status, json } = await srv.get('/api/projects');
  assert.equal(status, 200);
  assert.equal(json.current, dir);
  assert.deepEqual(json.projects, [
    { path: dir, name: 'a', saved: true, found: true },
    { path: b, name: 'b', saved: false, found: true },
  ]);
  assert.deepEqual(readJson(join(ws.home, '.config', 'forge', 'projects.json')), { current: dir, projects: [dir] });
});

test('ui: POST /api/project switches every later answer to the other project and remembers it', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a', { workflows: { dev: WORKFLOW } });
  const b = ws.project('b', { config: { branch: { base: 'develop' } }, workflows: { review: WORKFLOW } });
  writeRun(b, '7', 'review');
  const srv = await serve(t, { cwd: dir, home: ws.home });

  const res = await srv.post('/api/project', { path: b }, { headers: { 'x-forge-root': encodeURIComponent(dir) } });
  assert.equal(res.status, 200, 'the page of the previous project may switch');
  assert.equal(res.json.current, b);
  assert.deepEqual(readJson(join(ws.home, '.config', 'forge', 'projects.json')), { current: b, projects: [dir, b] });

  const state = (await srv.get('/api/state')).json;
  assert.equal(state.root, b);
  assert.deepEqual(state.workflows.map((w) => w.name), ['review']);
  assert.deepEqual(state.folders, ['../a']);
  assert.equal((await srv.get('/api/config')).json.config.branch.base, 'develop');
  assert.deepEqual((await srv.get('/api/runs')).json.runs.map((r) => r.dir), ['7/review']);

  assert.equal((await srv.post('/api/default', { name: 'review' }, { headers: { 'x-forge-root': encodeURIComponent(dir) } })).status, 409);
  assert.equal((await srv.post('/api/default', { name: 'review' })).status, 200);
  assert.equal(readJson(join(b, '.forge', 'config.json')).workflows.default, 'review');
  assert.equal(readJson(join(dir, '.forge', 'config.json')).workflows, undefined);
});

test('ui: POST /api/project refuses a folder without forge or a relative path', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const plain = ws.project('plain', { config: null });
  ws.project('b');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  for (const path of [plain, '../b', '', join(ws.parent, 'missing')]) {
    const res = await srv.post('/api/project', { path });
    assert.equal(res.status, 400, path);
    assert.match(res.json.error, /forge is not installed/);
  }
  assert.equal((await srv.get('/api/state')).json.root, dir);
});

test('ui: POST /api/project-forget takes a project off the list, never the open one', async (t) => {
  const ws = workspace(t);
  const dir = ws.project('a');
  const b = ws.project('b');
  const projectsFile = join(ws.home, '.config', 'forge', 'projects.json');
  const srv = await serve(t, { cwd: dir, home: ws.home });
  await srv.post('/api/project', { path: b });

  const open = await srv.post('/api/project-forget', { path: b });
  assert.equal(open.status, 400);
  assert.deepEqual(readJson(projectsFile).projects, [dir, b]);

  const res = await srv.post('/api/project-forget', { path: dir });
  assert.equal(res.status, 200);
  assert.deepEqual(readJson(projectsFile), { current: b, projects: [b] });
  assert.deepEqual(res.json.projects.find((p) => p.path === dir), { path: dir, name: 'a', saved: false, found: true });
});

test('ui: started outside a forge project, it opens the project saved as current', async (t) => {
  const ws = workspace(t);
  const b = ws.project('b');
  const plain = ws.project('plain', { config: null });
  writeFile(ws.home, '.config/forge/projects.json', JSON.stringify({ current: b, projects: [b] }));
  const srv = await serve(t, { cwd: plain, home: ws.home });
  assert.equal((await srv.get('/api/state')).json.root, b);
  assert.equal((await srv.get('/api/projects')).json.current, b);
});

test('ui: started outside a forge project with nothing saved, it exits with code 1 and says why', (t) => {
  const ws = workspace(t);
  const plain = ws.project('plain', { config: null });
  const env = { ...process.env, HOME: ws.home };
  const start = () => spawnSync(process.execPath, [join(SCRIPTS, 'ui.mjs'), '--port', '1'], { cwd: plain, env, encoding: 'utf8', timeout: 10000 });
  const none = start();
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no \.forge\/config\.json found here/);
  assert.equal(existsSync(join(ws.home, '.config', 'forge', 'projects.json')), false);

  writeFile(ws.home, '.config/forge/projects.json', JSON.stringify({ current: plain, projects: [plain] }));
  const stale = start();
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /Run \/forge:init/);
});

// ---------------------------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------------------------

test('ui: a non-API GET serves the built app, or 503 with a hint when it is not built', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  for (const path of ['/', '/workflows', '/runs/12/dev']) {
    const res = await srv.get(path);
    if (res.status === 503) {
      assert.match(res.type, /^text\/plain/);
      assert.match(res.text, /The app is not built: run "npm ci && npm run build"/);
    } else {
      assert.equal(res.status, 200, path);
      assert.match(res.type, /^text\/html/);
      assert.match(res.text, /<html/i);
    }
  }
  const escape = await srv.get('/..%2F..%2F..%2Fpackage.json');
  assert.ok([200, 503].includes(escape.status));
  assert.doesNotMatch(escape.text, /"forge-harness"/);
});

test('ui: without app/dist, a non-API GET answers 503 with how to build it, and the API still works', async (t) => {
  const ws = workspace(t);
  const copy = tempDir(t, 'forge-ui-plugin-');
  cpSync(join(SCRIPTS, '..'), join(copy, 'plugin'), { recursive: true });
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home, script: join(copy, 'plugin', 'scripts', 'ui.mjs') });
  const res = await srv.get('/workflows');
  assert.equal(res.status, 503);
  assert.match(res.type, /^text\/plain/);
  assert.match(res.text, /npm ci && npm run build/);
  assert.ok(res.text.includes(join(copy, 'app')));
  assert.equal((await srv.get('/api/state')).status, 200);
});

test('ui: POST /api/delete of an unknown workflow answers 404, not a server error', async (t) => {
  const ws = workspace(t);
  const srv = await serve(t, { cwd: ws.project('a'), home: ws.home });
  assert.equal((await srv.post('/api/delete', { name: 'nope' })).status, 404);
});
