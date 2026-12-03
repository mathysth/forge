#!/usr/bin/env node
// Workflow authoring helpers, shared by /forge:workflow, forge install and the web editor.
// A project can have several workflows in .forge/workflows/<name>.json (e.g. "dev" from a ticket,
// "review-feedback" from a merge request).
//   workflow.mjs list                  workflows of this project, their input and steps
//   workflow.mjs check [name|file]     validate one workflow, or all of them
//   workflow.mjs save <name> <file|->  validate a workflow and write it to .forge/workflows/<name>.json
//   workflow.mjs delete <name>
//   workflow.mjs skills                skills installed on this machine and in this project
//   workflow.mjs presets               starting points shipped with forge
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { findProjectRoot, loadConfig } from './lib/config.mjs';
import { WORKFLOW_NAME, deleteWorkflow, listPresets, listSkills, listWorkflows, ruleTargetErrors, saveWorkflow, validateWorkflow } from './lib/workflow.mjs';

function fail(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

const [cmd, arg, arg2] = process.argv.slice(2);
const root = findProjectRoot();
const needRoot = () => root || fail('forge: no .forge/config.json found. Run forge install first.');

function load(path) {
  const raw = path === '-' ? readFileSync(0, 'utf8') : readFileSync(path, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail(`not valid JSON: ${err.message}`);
  }
}

if (cmd === 'list') {
  needRoot();
  const def = loadConfig(root).workflows?.default;
  const list = listWorkflows(root).map(({ name, workflow }) => ({
    name, title: workflow.name || name, input: workflow.input || 'ticket', default: name === def, steps: (workflow.steps || []).map((s) => s.id),
  }));
  process.stdout.write(JSON.stringify(list, null, 2) + '\n');
} else if (cmd === 'check') {
  let targets;
  if (arg && WORKFLOW_NAME.test(arg) && !existsSync(arg)) {
    targets = listWorkflows(needRoot()).filter((w) => w.name === arg);
    if (!targets.length) fail(`no workflow named "${arg}"`);
  } else if (arg) targets = [{ name: arg, workflow: load(resolve(arg)) }];
  else {
    targets = listWorkflows(needRoot());
    if (!targets.length) fail('no workflow yet. Create one with /forge:workflow or forge ui.');
  }
  let bad = 0;
  for (const t of targets) {
    const errors = [...validateWorkflow(t.workflow), ...(root ? ruleTargetErrors(t.workflow, t.name, listWorkflows(root).map((w) => w.name)) : [])];
    if (errors.length) {
      bad++;
      process.stderr.write(`workflow ${t.name} invalid:\n- ${errors.join('\n- ')}\n`);
    } else process.stdout.write(`workflow ok: ${t.name}\n`);
  }
  process.exit(bad ? 1 : 0);
} else if (cmd === 'save') {
  needRoot();
  if (!arg || !arg2) fail('usage: workflow.mjs save <name> <file|->');
  if (!WORKFLOW_NAME.test(arg)) fail(`invalid name "${arg}": lowercase letters, digits, hyphens`);
  const wf = load(arg2 === '-' ? '-' : resolve(arg2));
  const errors = validateWorkflow(wf);
  if (errors.length) fail(`workflow invalid, not saved:\n- ${errors.join('\n- ')}`);
  process.stdout.write(`saved ${saveWorkflow(root, arg, wf)}\n`);
} else if (cmd === 'delete') {
  needRoot();
  try {
    deleteWorkflow(root, arg);
  } catch (err) {
    fail(err.message);
  }
  process.stdout.write(`deleted ${arg}\n`);
} else if (cmd === 'skills') {
  process.stdout.write(JSON.stringify(listSkills(root), null, 2) + '\n');
} else if (cmd === 'presets') {
  process.stdout.write(JSON.stringify(listPresets().map(({ workflow, ...p }) => ({ ...p, steps: workflow.steps.map((s) => s.id) })), null, 2) + '\n');
} else {
  fail('usage: workflow.mjs list | check [name|file] | save <name> <file|-> | delete <name> | skills | presets');
}
