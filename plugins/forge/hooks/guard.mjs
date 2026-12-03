#!/usr/bin/env node
// PreToolUse guard, active only in projects that have .forge/config.json.
// - Bash: blocks git subcommands listed in config.git.blocked.
// - Edit/Write/MultiEdit: blocks hand edits of run artifacts that must go through scripts
//   (ticket.json, contract.json, state.json) once they exist.
// Exit 2 = block, stderr is shown to the agent.
import { existsSync } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';
import { findProjectRoot, loadConfig, readStdinJson } from '../scripts/lib/config.mjs';

const input = readStdinJson();
const tool = input.tool_name;
const ti = input.tool_input || {};
const cwd = input.cwd || process.cwd();

function block(msg) {
  process.stderr.write(`forge guard: ${msg}\n`);
  process.exit(2);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function gitPatternRegex(pattern) {
  const words = pattern.trim().split(/\s+/).map(escapeRe);
  return new RegExp(`(^|[;&|(\\s])git(\\s+-[^\\s]+(\\s+[^-\\s][^\\s]*)?)*\\s+${words.join('\\s+(?:[^;&|]*\\s+)?')}(?=$|[\\s;&|)])`);
}

try {
  if (tool === 'Bash') {
    const root = findProjectRoot(cwd);
    if (!root) process.exit(0);
    const cfg = loadConfig(root);
    const command = String(ti.command || '').replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
    for (const pattern of cfg.git?.blocked || []) {
      const re = gitPatternRegex(pattern);
      const nested = /\b(?:sh|bash|zsh|eval)\b/.test(ti.command || '') && re.test(String(ti.command).replace(/['"]/g, ' '));
      if (re.test(command) || nested) {
        block(`"git ${pattern}" is blocked in this project (.forge/config.json → git.blocked). Ask the user to run it, or to remove it from the list.`);
      }
    }
    process.exit(0);
  }

  if (['Edit', 'Write', 'MultiEdit'].includes(tool)) {
    const file = ti.file_path ? resolve(cwd, ti.file_path) : null;
    if (!file) process.exit(0);
    const root = findProjectRoot(dirname(file));
    if (!root) process.exit(0);
    const cfg = loadConfig(root);
    const runsDir = resolve(root, cfg.paths?.runs || '.forge/runs') + sep;
    if (!file.startsWith(runsDir)) process.exit(0);
    const name = basename(file);
    if (name === 'contract.json' && existsSync(file)) {
      block('contract.json is append-only through the script. Use contract.mjs set|amend (see the forge skills).');
    }
    if (name === 'state.json') block('state.json is owned by run.mjs. Use run.mjs done|answered|resume.');
    if (name === 'ticket.json' && existsSync(file)) block('ticket.json is the fetched source of truth. Re-run ticket.mjs fetch instead of editing it.');
    process.exit(0);
  }
} catch (err) {
  process.stderr.write(`forge guard: skipped (${err.message})\n`);
  process.exit(0);
}
process.exit(0);
