import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commit, fakeBin, makeProject, runScript, writeFile } from '../helpers.mjs';
import { MAP_OFF, refreshMap } from '../../plugin/scripts/lib/map.mjs';

const NO_GRAPHIFY = process.env.PATH.split(':').filter((d) => d && !existsSync(join(d, 'graphify'))).join(':');

function usePath(t, path) {
  const before = process.env.PATH;
  process.env.PATH = path;
  t.after(() => { process.env.PATH = before; });
}

// A fake graphify that appends "<cwd> <args>" to calls.log next to it; failing makes it exit 1.
function fakeGraphify(t, { failing = false } = {}) {
  const record = 'echo "$PWD $*" >> "$(dirname "$0")/calls.log"';
  const bin = fakeBin(t, { graphify: failing ? `${record}\necho 'first line' >&2\necho 'graph is locked' >&2\nexit 1` : record });
  const log = join(bin, 'calls.log');
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []);
  return { path: `${bin}:${NO_GRAPHIFY}`, calls };
}

const withGraph = (dir, out = 'graphify-out') => writeFile(dir, `${out}/graph.json`, '{"nodes":[]}');

test('MAP_OFF tells the agent not to use the map', () => {
  assert.match(MAP_OFF, /code map is turned off/);
});

test('no graphify on PATH', (t) => {
  usePath(t, NO_GRAPHIFY);
  const dir = makeProject(t);
  withGraph(dir);
  assert.equal(refreshMap(dir), 'No code map: Graphify is not installed (uv tool install graphifyy). Find code with grep and an Explore subagent.');
});

test('graphify installed but no graph yet', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t);
  assert.match(refreshMap(dir), /^No code map yet: run `graphify extract \. --code-only` at the repository root/);
  assert.deepEqual(fake.calls(), []);
});

test('first refresh updates the map and writes the stamp, the next one skips the update', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t);
  withGraph(dir);

  const first = refreshMap(dir);
  assert.match(first, new RegExp(`^Code map ${join(dir, 'graphify-out', 'graph.json')}: updated to the code on disk\\.\\n`));
  assert.match(first, /graphify query "<concept from the ticket>"/);
  assert.deepEqual(fake.calls(), [`${dir} update .`]);
  assert.ok(existsSync(join(dir, 'graphify-out', '.forge-stamp')));

  const second = refreshMap(dir);
  assert.match(second, /: already up to date with the code on disk\.\n/);
  assert.equal(fake.calls().length, 1);
});

test('the map is refreshed from a subfolder of the repository', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t, { files: { 'src/a.js': 'a\n' } });
  withGraph(dir);
  assert.match(refreshMap(join(dir, 'src')), /updated to the code on disk/);
  assert.deepEqual(fake.calls(), [`${dir} update .`]);
});

test('a code change, a new file or a commit triggers an update; the map folder does not', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t);
  withGraph(dir);
  refreshMap(dir);
  assert.equal(fake.calls().length, 1);

  writeFile(dir, 'graphify-out/extra.json', '{}');
  assert.match(refreshMap(dir), /already up to date/);
  assert.equal(fake.calls().length, 1);

  writeFile(dir, 'README.md', 'changed\n');
  assert.match(refreshMap(dir), /updated to the code on disk/);
  assert.equal(fake.calls().length, 2);

  writeFile(dir, 'new.js', 'x\n');
  assert.match(refreshMap(dir), /updated to the code on disk/);
  assert.equal(fake.calls().length, 3);

  commit(dir);
  assert.match(refreshMap(dir), /updated to the code on disk/);
  assert.equal(fake.calls().length, 4);
  assert.match(refreshMap(dir), /already up to date/);
  assert.equal(fake.calls().length, 4);
});

test('an update that fails keeps the old map and says so', (t) => {
  const fake = fakeGraphify(t, { failing: true });
  usePath(t, fake.path);
  const dir = makeProject(t);
  withGraph(dir);
  const res = refreshMap(dir);
  assert.match(res, /: could not be updated \(graph is locked\), so it may miss the latest changes\.\n/);
  assert.equal(existsSync(join(dir, 'graphify-out', '.forge-stamp')), false);
  refreshMap(dir);
  assert.equal(fake.calls().length, 2);
});

test('a worktree without a map gets a copy of the main checkout\'s, then updates it', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t);
  withGraph(dir);
  const parent = mkdtempSync(join(tmpdir(), 'forge-wt-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const worktree = join(parent, 'wt');
  execFileSync('git', ['worktree', 'add', '-q', '--detach', worktree, 'HEAD'], { cwd: dir, stdio: 'pipe' });

  const res = refreshMap(worktree);
  assert.match(res, new RegExp(`^Code map ${join(worktree, 'graphify-out', 'graph.json')}: copied from the main checkout and updated to this worktree\\.`));
  assert.equal(readFileSync(join(worktree, 'graphify-out', 'graph.json'), 'utf8'), '{"nodes":[]}');
  assert.deepEqual(fake.calls(), [`${worktree} update .`]);
  assert.match(refreshMap(worktree), /already up to date/);
});

test('a worktree when the main checkout has no map either', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t);
  const parent = mkdtempSync(join(tmpdir(), 'forge-wt-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const worktree = join(parent, 'wt');
  execFileSync('git', ['worktree', 'add', '-q', '--detach', worktree, 'HEAD'], { cwd: dir, stdio: 'pipe' });
  assert.match(refreshMap(worktree), /^No code map yet/);
  assert.equal(existsSync(join(worktree, 'graphify-out')), false);
});

test('config map.graphify overrides the update command, the extract command and the output folder', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = makeProject(t, { config: { map: { graphify: { update: 'graphify custom-update --fast', extract: 'graphify extract src', out: 'map-out' } } } });
  assert.match(refreshMap(dir), /^No code map yet: run `graphify extract src`/);

  withGraph(dir, 'map-out');
  const res = refreshMap(dir);
  assert.match(res, new RegExp(`^Code map ${join(dir, 'map-out', 'graph.json')}: updated to the code on disk`));
  assert.match(res, /Do not read map-out\/GRAPH_REPORT\.md in full/);
  assert.deepEqual(fake.calls(), [`${dir} custom-update --fast`]);
  assert.ok(existsSync(join(dir, 'map-out', '.forge-stamp')));

  writeFile(dir, 'map-out/other.json', '{}');
  assert.match(refreshMap(dir), /already up to date/);
});

test('a folder that is not a git repository', (t) => {
  const fake = fakeGraphify(t);
  usePath(t, fake.path);
  const dir = mkdtempSync(join(tmpdir(), 'forge-nogit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  withGraph(dir);
  assert.match(refreshMap(dir), /updated to the code on disk/);
  assert.deepEqual(fake.calls(), [`${dir} update .`]);
});

test('CLI refresh prints what refreshMap says', (t) => {
  const fake = fakeGraphify(t);
  const dir = makeProject(t);
  const none = runScript('map.mjs', ['refresh'], { cwd: dir, env: { PATH: NO_GRAPHIFY } });
  assert.equal(none.code, 0, none.stderr);
  assert.match(none.stdout, /^No code map: Graphify is not installed/);

  const noGraph = runScript('map.mjs', [], { cwd: dir, env: { PATH: fake.path } });
  assert.match(noGraph.stdout, /^No code map yet/);

  withGraph(dir);
  const updated = runScript('map.mjs', ['refresh'], { cwd: dir, env: { PATH: fake.path } });
  assert.match(updated.stdout, /updated to the code on disk/);
  assert.match(runScript('map.mjs', ['refresh'], { cwd: dir, env: { PATH: fake.path } }).stdout, /already up to date/);
  assert.equal(fake.calls().length, 1);
});

test('CLI unknown command', (t) => {
  const res = runScript('map.mjs', ['build'], { cwd: makeProject(t), env: { PATH: NO_GRAPHIFY } });
  assert.equal(res.code, 1);
  assert.equal(res.stderr, 'usage: map.mjs refresh\n');
});
