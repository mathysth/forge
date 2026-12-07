#!/usr/bin/env node
// check-edited.mjs: Claude Code runs this hook after every file edit (hooks.json, PostToolUse). It
// runs the project's quick checks on the edited file, so the agent fixes lint errors right away
// instead of at review. Only in projects that have .forge/config.json; files in .forge/ are skipped.
//
// The checks come from config checks.on_edit, chosen at forge install:
//   [{ "match": "\\.(ts|vue)$", "run": "npx eslint {file}", "timeout": 60 }]
// A failing check exits 2, which sends its output (last 40 lines) straight back to the agent. A check
// that times out is skipped with a note.
import { execSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import { findProjectRoot, loadConfig, readStdinJson } from '../scripts/lib/config.mjs';

const input = readStdinJson();
const cwd = input.cwd || process.cwd();
const filePath = input.tool_input?.file_path;
if (!filePath) process.exit(0);

const file = resolve(cwd, filePath);
const root = findProjectRoot(dirname(file));
if (!root) process.exit(0);

let config;
try {
  config = loadConfig(root);
} catch (err) {
  process.stderr.write(`forge check: ${err.message}\n`);
  process.exit(0);
}

const rel = relative(root, file);
if (rel.startsWith('.forge')) process.exit(0);

const failures = [];
for (const check of config.checks?.on_edit || []) {
  if (check.match && !new RegExp(check.match).test(rel)) continue;
  const command = check.run.replaceAll('{file}', JSON.stringify(rel));
  try {
    execSync(command, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: (check.timeout || 60) * 1000, encoding: 'utf8' });
  } catch (err) {
    if (err.signal === 'SIGTERM') {
      process.stderr.write(`forge check: "${command}" timed out, skipped\n`);
      continue;
    }
    const output = `${err.stdout || ''}${err.stderr || ''}`.trim().split('\n').slice(-40).join('\n');
    failures.push(`$ ${command}\n${output}`);
  }
}

if (failures.length) {
  process.stderr.write(`forge check failed on ${rel}. Fix these before moving on:\n\n${failures.join('\n\n')}\n`);
  process.exit(2);
}
