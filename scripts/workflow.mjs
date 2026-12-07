#!/usr/bin/env node
// workflow.mjs: manage the project's workflows from the command line. Called by the /forge:workflow
// skill (which builds a workflow with the user) and by `forge install` (start from a template).
// The web editor does the same through ui.mjs. Every write is validated first.
//
// Commands:
//   workflow.mjs list                  the project's workflows: input, default, steps
//   workflow.mjs check [name|file]     validate one workflow, or all of them (exit 1 if one is invalid)
//   workflow.mjs save <name> <file|->  validate a workflow and write it to .forge/workflows/<name>.json
//   workflow.mjs delete <name>
//   workflow.mjs skills                skills installed on this machine and in this project
//   workflow.mjs presets               the templates shipped with forge
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fail, printJson } from './lib/cli.mjs';
import { findProjectRoot, loadConfig } from './lib/config.mjs';
import { listSkills } from './lib/skills.mjs';
import { WORKFLOW_NAME, deleteWorkflow, listPresets, listWorkflows, ruleTargetErrors, saveWorkflow, validateWorkflow } from './lib/workflow.mjs';

const root = findProjectRoot();
const needRoot = () => root || fail('forge: no .forge/config.json found. Run forge install first.');

function cmdList() {
  needRoot();
  const defaultName = loadConfig(root).workflows?.default;
  printJson(listWorkflows(root).map(({ name, workflow }) => ({
    name,
    title: workflow.name || name,
    input: workflow.input || 'ticket',
    default: name === defaultName,
    steps: (workflow.steps || []).map((s) => s.id),
  })));
}

// The argument is a workflow name of this project, or a JSON file anywhere.
function cmdCheck(target) {
  let targets;
  if (target && WORKFLOW_NAME.test(target) && !existsSync(target)) {
    targets = listWorkflows(needRoot()).filter((w) => w.name === target);
    if (!targets.length) fail(`no workflow named "${target}"`);
  } else if (target) {
    targets = [{ name: target, workflow: readJson(resolve(target)) }];
  } else {
    targets = listWorkflows(needRoot());
    if (!targets.length) fail('no workflow yet. Create one with /forge:workflow or forge ui.');
  }

  let invalid = 0;
  for (const { name, workflow } of targets) {
    const errors = [...validateWorkflow(workflow), ...(root ? ruleTargetErrors(workflow, name, root) : [])];
    if (errors.length) {
      invalid++;
      process.stderr.write(`workflow ${name} invalid:\n- ${errors.join('\n- ')}\n`);
    } else {
      process.stdout.write(`workflow ok: ${name}\n`);
    }
  }
  process.exit(invalid ? 1 : 0);
}

function cmdSave(name, source) {
  needRoot();
  if (!name || !source) fail('usage: workflow.mjs save <name> <file|->');
  if (!WORKFLOW_NAME.test(name)) fail(`invalid name "${name}": lowercase letters, digits, hyphens`);
  const workflow = readJson(source === '-' ? '-' : resolve(source));
  const errors = validateWorkflow(workflow);
  if (errors.length) fail(`workflow invalid, not saved:\n- ${errors.join('\n- ')}`);
  process.stdout.write(`saved ${saveWorkflow(root, name, workflow)}\n`);
}

function cmdDelete(name) {
  needRoot();
  try {
    deleteWorkflow(root, name);
  } catch (err) {
    fail(err.message);
  }
  process.stdout.write(`deleted ${name}\n`);
}

function cmdPresets() {
  printJson(listPresets().map(({ workflow, ...preset }) => ({ ...preset, steps: workflow.steps.map((s) => s.id) })));
}

// "-" reads the workflow from stdin.
function readJson(path) {
  const raw = readFileSync(path === '-' ? 0 : path, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail(`not valid JSON: ${err.message}`);
  }
}

const [command, arg, arg2] = process.argv.slice(2);
switch (command) {
  case 'list': cmdList(); break;
  case 'check': cmdCheck(arg); break;
  case 'save': cmdSave(arg, arg2); break;
  case 'delete': cmdDelete(arg); break;
  case 'skills': printJson(listSkills(root)); break;
  case 'presets': cmdPresets(); break;
  default: fail('usage: workflow.mjs list | check [name|file] | save <name> <file|-> | delete <name> | skills | presets');
}
