#!/usr/bin/env node
// PostToolUse: after an Edit/Write, run the project's on_edit checks that match the file.
// config.checks.on_edit: [{ "match": "\\.(ts|vue)$", "run": "npx eslint {file}", "timeout": 60 }]
// A failing check exits 2 so its output goes straight back to the agent.
import { execSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import { findProjectRoot, loadConfig, readStdinJson } from '../scripts/lib/config.mjs';

const input = readStdinJson();
const ti = input.tool_input || {};
const cwd = input.cwd || process.cwd();
if (!ti.file_path) process.exit(0);

const file = resolve(cwd, ti.file_path);
const root = findProjectRoot(dirname(file));
if (!root) process.exit(0);

let cfg;
try {
  cfg = loadConfig(root);
} catch (err) {
  process.stderr.write(`forge check: ${err.message}\n`);
  process.exit(0);
}

const rel = relative(root, file);
if (rel.startsWith('.forge')) process.exit(0);

const failures = [];
for (const check of cfg.checks?.on_edit || []) {
  if (check.match && !new RegExp(check.match).test(rel)) continue;
  const cmd = check.run.replaceAll('{file}', JSON.stringify(rel));
  try {
    execSync(cmd, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: (check.timeout || 60) * 1000, encoding: 'utf8' });
  } catch (err) {
    if (err.signal === 'SIGTERM') {
      process.stderr.write(`forge check: "${cmd}" timed out, skipped\n`);
      continue;
    }
    const output = `${err.stdout || ''}${err.stderr || ''}`.trim().split('\n').slice(-40).join('\n');
    failures.push(`$ ${cmd}\n${output}`);
  }
}

if (failures.length) {
  process.stderr.write(`forge check failed on ${rel}. Fix these before moving on:\n\n${failures.join('\n\n')}\n`);
  process.exit(2);
}
process.exit(0);
