import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { commit, makeProject, runScript, writeFile } from '../helpers.mjs';

const RUN = '.forge/runs/12/dev';

const CONTRACT = {
  ticket: { id: '12', title: 'Export as CSV' },
  requirements: [
    { id: 'R1', text: 'The export button downloads a CSV file', source: 'description', verify: 'browser' },
    { id: 'R2', text: 'Dates in the CSV are ISO 8601', source: 'comment alice/2026-01-02', verify: 'test' },
    { id: 'R3', text: 'The export is logged for audit', source: 'implicit', verify: 'none' },
  ],
};

function withContract(t, contract = CONTRACT) {
  const dir = makeProject(t);
  writeFile(dir, `${RUN}/contract.json`, JSON.stringify(contract, null, 2));
  return dir;
}

const readContract = (dir) => JSON.parse(readFileSync(join(dir, RUN, 'contract.json'), 'utf8'));

test('contract check: a valid contract', (t) => {
  const dir = withContract(t);
  const res = runScript('contract.mjs', ['check', RUN], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout, 'contract ok: 3 requirements\n');
});

test('contract check: every problem is listed', (t) => {
  const dir = withContract(t, {
    ticket: {},
    requirements: [
      { id: 'R1', text: 'short', source: 'description', verify: 'browser' },
      { id: 'R1', text: 'A long enough behavior', verify: 'manual' },
      { id: 'req-3', text: 'Another observable behavior', source: 'implicit', verify: 'cli', results: 'pass' },
    ],
  });
  const res = runScript('contract.mjs', ['check', RUN], { cwd: dir });
  assert.equal(res.code, 1);
  for (const message of [
    'ticket.id is required',
    'requirements[0].text must state an observable behavior',
    'requirements[1].id R1 is duplicated',
    'requirements[1].source is required',
    'requirements[1].verify must be one of browser|cli|test|review|none',
    'requirements[2].id must look like R1, R2',
    'requirements[2].results must be an object keyed by step id',
  ]) assert.ok(res.stderr.includes(message), `${message}\n${res.stderr}`);
});

test('contract check: an empty requirement list is invalid', (t) => {
  const dir = withContract(t, { ticket: { id: '12' }, requirements: [] });
  const res = runScript('contract.mjs', ['check', RUN], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /requirements must be a non-empty array/);
});

test('contract set: records a result per step and prints the overall status', (t) => {
  const dir = withContract(t);
  const res = runScript('contract.mjs', ['set', RUN, 'R1', 'pass', '--by', 'runtime', '--evidence', 'CSV downloaded'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout, 'R1 runtime=pass (overall pass)\n');
  const result = readContract(dir).requirements[0].results.runtime;
  assert.equal(result.status, 'pass');
  assert.equal(result.evidence, 'CSV downloaded');
  assert.ok(!Number.isNaN(Date.parse(result.at)));
  const second = runScript('contract.mjs', ['set', RUN, 'R1', 'fail', '--by', 'verify', '--evidence', 'no header row'], { cwd: dir });
  assert.equal(second.stdout, 'R1 verify=fail (overall fail)\n');
});

test('contract set: works from a subfolder of the project', (t) => {
  const dir = withContract(t);
  mkdirSync(join(dir, 'src'));
  const res = runScript('contract.mjs', ['set', RUN, 'R2', 'unverified', '--by', 'verify'], { cwd: join(dir, 'src') });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(readContract(dir).requirements[1].results.verify.status, 'unverified');
});

test('contract set: refuses a bad status, a missing --by or --evidence, an unknown requirement', (t) => {
  const dir = withContract(t);
  const cases = [
    [['R1', 'ok', '--by', 'v', '--evidence', 'e'], /status must be one of pass\|fail\|unverified\|unverifiable/],
    [['R1', 'pass', '--evidence', 'e'], /--by <step id> is required/],
    [['R1', 'pass', '--by', 'v'], /--evidence is required/],
    [['R9', 'pass', '--by', 'v', '--evidence', 'e'], /unknown requirement R9/],
  ];
  for (const [args, message] of cases) {
    const res = runScript('contract.mjs', ['set', RUN, ...args], { cwd: dir });
    assert.equal(res.code, 1, args.join(' '));
    assert.match(res.stderr, message);
  }
  assert.deepEqual(readContract(dir), CONTRACT);
});

test('contract amend: adds the next requirement and drops one, each with its reason in the history', (t) => {
  const dir = withContract(t);
  const add = runScript('contract.mjs', ['amend', RUN, '--add', 'The export has a UTF-8 BOM', '--source', 'comment bob', '--reason', 'Excel', '--verify', 'test'], { cwd: dir });
  assert.equal(add.code, 0, add.stderr);
  assert.equal(add.stdout, 'added R4\n');
  const drop = runScript('contract.mjs', ['amend', RUN, '--drop', 'R3', '--reason', 'out of scope'], { cwd: dir });
  assert.equal(drop.stdout, 'dropped R3\n');
  const contract = readContract(dir);
  assert.deepEqual(contract.requirements[3], { id: 'R4', text: 'The export has a UTF-8 BOM', source: 'comment bob', kind: 'explicit', verify: 'test', results: {} });
  assert.equal(contract.requirements[2].dropped, true);
  assert.deepEqual(contract.history.map(({ action, id, reason }) => ({ action, id, reason })), [
    { action: 'add', id: 'R4', reason: 'Excel' },
    { action: 'drop', id: 'R3', reason: 'out of scope' },
  ]);
  assert.equal(runScript('contract.mjs', ['check', RUN], { cwd: dir }).code, 0);
});

test('contract amend: needs a reason, a source when adding, and --add or --drop', (t) => {
  const dir = withContract(t);
  const cases = [
    [['--add', 'Something observable'], /--reason is required/],
    [['--add', 'Something observable', '--reason', 'r'], /--source is required when adding/],
    [['--drop', 'R9', '--reason', 'r'], /unknown requirement R9/],
    [['--reason', 'r'], /amend needs --add or --drop/],
  ];
  for (const [args, message] of cases) {
    const res = runScript('contract.mjs', ['amend', RUN, ...args], { cwd: dir });
    assert.equal(res.code, 1, args.join(' '));
    assert.match(res.stderr, message);
  }
  assert.deepEqual(readContract(dir), CONTRACT);
});

test('contract amend: refuses a requirement that check would reject', (t) => {
  const dir = withContract(t);
  const res = runScript('contract.mjs', ['amend', RUN, '--add', 'The export has a BOM', '--source', 's', '--reason', 'r', '--verify', 'manual'], { cwd: dir });
  assert.equal(res.code, 1);
});

test('contract summary: overall status per requirement and totals', (t) => {
  const dir = withContract(t, {
    ticket: { id: '12' },
    requirements: [
      { id: 'R1', text: 'All steps passed it', source: 's', verify: 'browser', results: { verify: { status: 'pass' }, runtime: { status: 'pass' } } },
      { id: 'R2', text: 'One step failed it', source: 's', verify: 'test', results: { verify: { status: 'pass' }, runtime: { status: 'fail' } } },
      { id: 'R3', text: 'Nobody looked at it', source: 's', verify: 'cli' },
      { id: 'R4', text: 'Cannot be proven here', source: 's', verify: 'none' },
      { id: 'R5', text: 'A step could not prove it', source: 's', verify: 'browser', results: { runtime: { status: 'unverifiable' } } },
      { id: 'R6', text: 'Dropped during the run', source: 's', verify: 'test', dropped: true, results: { verify: { status: 'fail' } } },
      { id: 'R7', text: 'Half proven so far', source: 's', verify: 'test', results: { verify: { status: 'pass' }, runtime: { status: 'unverified' } } },
    ],
  });
  const res = runScript('contract.mjs', ['summary', RUN], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.ticket, { id: '12' });
  assert.deepEqual(res.json.requirements.map((r) => [r.id, r.overall]), [
    ['R1', 'pass'], ['R2', 'fail'], ['R3', 'unverified'], ['R4', 'unverifiable'], ['R5', 'unverifiable'], ['R6', 'dropped'], ['R7', 'unverified'],
  ]);
  assert.deepEqual(res.json.totals, { pass: 1, fail: 1, unverified: 2, unverifiable: 2, dropped: 1 });
});

test('contract: missing contract, missing run dir and unknown command', (t) => {
  const dir = makeProject(t);
  const missing = runScript('contract.mjs', ['check', RUN], { cwd: dir });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /no contract at .*contract\.json/);
  const noDir = runScript('contract.mjs', ['check'], { cwd: dir });
  assert.equal(noDir.code, 1);
  assert.match(noDir.stderr, /missing <run_dir>/);
  const unknown = runScript('contract.mjs', ['sign', RUN], { cwd: dir });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /usage: contract\.mjs/);
});

test('principles list: solid by default, shipped and project principles available', (t) => {
  const dir = makeProject(t);
  writeFile(dir, '.forge/principles/clean-code.md', '---\ntitle: Clean code\n---\nNames say what they mean.\n');
  const res = runScript('principles.mjs', ['list'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.json.active.length, 1);
  assert.equal(res.json.active[0].name, 'solid');
  assert.equal(res.json.active[0].title, 'SOLID design');
  assert.match(res.json.active[0].path, /plugin\/principles\/solid\.md$/);
  assert.ok(res.json.available.includes('solid'));
  assert.ok(res.json.available.includes('clean-code'));
});

test('principles: a project file replaces the shipped one, unknown names are reported by show', (t) => {
  const dir = makeProject(t, { config: { principles: ['solid', 'clean-code', 'ghost'] } });
  writeFile(dir, '.forge/principles/solid.md', '---\ntitle: Our SOLID\n---\nOur own take.\n');
  writeFile(dir, '.forge/principles/clean-code.md', '---\ntitle: Clean code\n---\nNames say what they mean.\n');
  const list = runScript('principles.mjs', [], { cwd: dir });
  assert.deepEqual(list.json.active.map((p) => [p.name, p.title]), [['solid', 'Our SOLID'], ['clean-code', 'Clean code'], ['ghost', null]]);
  assert.equal(list.json.active[0].path, join(dir, '.forge', 'principles', 'solid.md'));
  const show = runScript('principles.mjs', ['show'], { cwd: dir });
  assert.equal(show.code, 0, show.stderr);
  assert.equal(show.stdout, '---\ntitle: Our SOLID\n---\nOur own take.\n\n---\ntitle: Clean code\n---\nNames say what they mean.\n\n');
  assert.match(show.stderr, /unknown principles ignored: ghost/);
});

test('principles: outside a project and with an unknown command', (t) => {
  const outside = runScript('principles.mjs', ['list'], { cwd: makeProject(t, { config: null }) });
  assert.equal(outside.code, 1);
  assert.match(outside.stderr, /no \.forge\/config\.json found/);
  const unknown = runScript('principles.mjs', ['edit'], { cwd: makeProject(t) });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /usage: principles\.mjs list\|show/);
});

const JS_TEST = `import { test } from 'node:test';
test('adds', () => {
  assert.equal(add(1, 2), 3);
  expect(add(2, 2)).toBe(4);
});
test('subtracts', () => {
  assert.equal(sub(3, 1), 2);
});
`;

const PHP_TEST = `<?php
class CartTest extends TestCase {
    public function testTotal() { $this->assertEquals(3, total()); }
    /** @test */
    public function it_empties() { $this->assertTrue(empty_cart()); }
}
`;

function branchProject(t) {
  const dir = makeProject(t, { files: { 'src/math.js': 'export const add = (a, b) => a + b;\n', 'test/math.test.js': JS_TEST, 'tests/CartTest.php': PHP_TEST, 'test/helpers.js': 'export const x = 1;\n' } });
  execFileSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: dir });
  return dir;
}

test('tests weakened: untouched or strengthened tests are ok', (t) => {
  const dir = branchProject(t);
  writeFile(dir, 'src/math.js', 'export const add = (a, b) => b + a;\n');
  writeFile(dir, 'test/math.test.js', `${JS_TEST}test('more', () => { assert.ok(true); });\n`);
  commit(dir);
  const res = runScript('tests.mjs', ['weakened', 'main'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.json.base, 'main');
  assert.match(res.json.since, /^[0-9a-f]{40}$/);
  assert.deepEqual(res.json.deleted, []);
  assert.deepEqual(res.json.weakened, []);
  assert.equal(res.json.ok, true);
});

test('tests weakened: deleted tests, dropped assertions and new skips, committed or not', (t) => {
  const dir = branchProject(t);
  rmSync(join(dir, 'tests/CartTest.php'));
  commit(dir);
  writeFile(dir, 'test/math.test.js', JS_TEST.replace("  expect(add(2, 2)).toBe(4);\n", '').replace("test('subtracts'", "test.skip('subtracts'"));
  const res = runScript('tests.mjs', ['weakened', 'main'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.deleted, ['tests/CartTest.php']);
  assert.deepEqual(res.json.weakened, [{
    file: 'test/math.test.js',
    before: { tests: 2, assertions: 3, skips: 0 },
    after: { tests: 1, assertions: 2, skips: 1 },
  }]);
  assert.equal(res.json.ok, false);
});

test('tests weakened: a test file renamed to a non-test name counts as deleted, a renamed test keeps its counts', (t) => {
  const dir = branchProject(t);
  execFileSync('git', ['mv', 'tests/CartTest.php', 'src/CartCheck.php'], { cwd: dir });
  execFileSync('git', ['mv', 'test/math.test.js', 'test/arith.test.js'], { cwd: dir });
  commit(dir);
  const res = runScript('tests.mjs', ['weakened', 'main'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.deleted, ['tests/CartTest.php']);
  assert.deepEqual(res.json.weakened, []);
});

test('tests weakened: PHP tests and assertions are counted', (t) => {
  const dir = branchProject(t);
  writeFile(dir, 'tests/CartTest.php', PHP_TEST.replace('$this->assertTrue(empty_cart());', 'empty_cart();'));
  commit(dir);
  const res = runScript('tests.mjs', ['weakened', 'main'], { cwd: dir });
  assert.deepEqual(res.json.weakened.map((w) => [w.file, w.before.assertions, w.after.assertions]), [['tests/CartTest.php', 2, 1]]);
});

test('tests weakened: a test file added on the branch is not a failure', (t) => {
  const dir = branchProject(t);
  writeFile(dir, 'test/new.test.js', "test('new', () => { assert.ok(true); });\n");
  commit(dir);
  const res = runScript('tests.mjs', ['weakened', 'main'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.json?.ok, true);
});

test('tests weakened: same answer from a subfolder of the repository', (t) => {
  const dir = branchProject(t);
  writeFile(dir, 'test/math.test.js', `${JS_TEST}// touched\n`);
  commit(dir);
  const res = runScript('tests.mjs', ['weakened', 'main'], { cwd: join(dir, 'src') });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.weakened, []);
});

test('tests weakened: usage and unknown base', (t) => {
  const dir = branchProject(t);
  const usage = runScript('tests.mjs', ['weakened'], { cwd: dir });
  assert.equal(usage.code, 1);
  assert.match(usage.stderr, /usage: tests\.mjs weakened <base branch>/);
  const unknown = runScript('tests.mjs', ['weakened', 'no-such-branch'], { cwd: dir });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /cannot find the base "no-such-branch"/);
});
