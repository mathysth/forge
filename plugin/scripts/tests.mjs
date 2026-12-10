#!/usr/bin/env node
// tests.mjs: did the change make the tests easier to pass? An agent that cannot make a test green may
// delete it, drop its assertions or skip it. This compares every test file the change touched with
// its version at the base, so the evaluators see it as a fact rather than having to notice it.
//   tests.mjs weakened <base>   Test files deleted, or with fewer tests or assertions, or more skips (JSON).
// Counting is textual: a refactor that merges two tests shows up too, and the evaluator judges it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail, printJson } from './lib/cli.mjs';

const TEST_FILE = /(^|\/)(tests?|__tests__|spec|specs)\/|\.(test|spec)\.[cm]?[jt]sx?$|Test\.php$|_test\.(go|py|rb)$|(^|\/)test_[^/]*\.py$|_spec\.rb$/;
const COUNTS = {
  tests: /\b(?:it|test)(?:\.each\([^)]*\))?\s*\(|@test\b|\bfunction\s+test\w*\s*\(|\bdef\s+test_\w*|\bfunc\s+Test\w*/g,
  assertions: /\bexpect\s*\(|\bassert\w*\s*[(.]|->assert\w*\s*\(|::assert\w*\s*\(|\.should\b|\bt\.(?:Error|Fatal)f?\(/g,
  skips: /\b(?:it|test|describe)\.(?:skip|todo)\s*\(|\bx(?:it|test|describe)\s*\(|markTestSkipped|markTestIncomplete|@skip\b|pytest\.mark\.skip|\bt\.Skip\w*\(|\.only\s*\(/g,
};

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
const count = (text) => Object.fromEntries(Object.entries(COUNTS).map(([k, re]) => [k, (text.match(re) || []).length]));

const [command, base] = process.argv.slice(2);
if (command !== 'weakened' || !base) fail('usage: tests.mjs weakened <base branch>');

let since;
try {
  since = git('merge-base', base, 'HEAD').trim();
} catch {
  fail(`forge: cannot find the base "${base}" (git fetch?)`);
}

// git diff names files from the repository root, whatever the current folder.
const top = git('rev-parse', '--show-toplevel').trim();
const deleted = [];
const weakened = [];
for (const line of git('diff', '--name-status', '-M', since).split('\n').filter(Boolean)) {
  const [status, from, to = from] = line.split('\t');
  if (!TEST_FILE.test(from) || status === 'A') continue;
  if (status === 'D' || (status.startsWith('R') && !TEST_FILE.test(to))) {
    deleted.push(from);
    continue;
  }
  const before = count(git('show', `${since}:${from}`));
  const after = count(existsSync(join(top, to)) ? readFileSync(join(top, to), 'utf8') : '');
  if (after.tests < before.tests || after.assertions < before.assertions || after.skips > before.skips) {
    weakened.push({ file: to, ...(from !== to ? { was: from } : {}), before, after });
  }
}
printJson({ base, since, deleted, weakened, ok: !deleted.length && !weakened.length });
