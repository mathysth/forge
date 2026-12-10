// Workflows: the chains of steps a project defines in .forge/workflows/<name>.json (e.g. "dev" from a
// ticket, "review-feedback" from a merge request). This module reads, writes, picks and validates them.
// Used by run.mjs (which workflow a run follows), workflow.mjs (the command the skills call), the web
// editor (ui.mjs) and the forge command (forge add, forge install).
//
// A workflow, in short (plugin/docs/workflow.md has every field):
//   { version: 2, name, input: ticket|merge-request|text, path?, notes?,
//     steps: [{ id, skill, args, context: main|fresh, model, effort, stop, verdict, when, map, outputs, notes, rules }],
//     loops: [{ id, checks: [step ids], fix: step id, max: 1-5 }] }
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { PLUGIN_ROOT } from './config.mjs';

export const STOP_VALUES = ['never', 'if-questions', 'always'];
export const CONTEXT_VALUES = ['main', 'fresh'];
export const WHEN_VALUES = ['always', 'runtime'];
export const PLACEHOLDERS = ['input', 'failed_reports', 'ticket_ref', 'ticket_id', 'run_dir', 'base', 'project_root'];
export const INPUT_VALUES = ['ticket', 'merge-request', 'text'];
export const WORKFLOW_NAME = /^[a-z][a-z0-9-]{0,39}$/;
export const RULE_THEN = ['switch', 'stop'];
// Claude Code's model aliases; a full model id (claude-…) is accepted too. Unset means the session's.
export const MODEL_ALIASES = ['haiku', 'sonnet', 'opus', 'fable'];
export const EFFORT_VALUES = ['low', 'medium', 'high', 'xhigh', 'max'];
// What the editor offers, by provider. forge runs fresh-context steps through Claude Code's Agent
// tool, whose model takes a family alias that always means the family's latest model: the versions
// below are shown to the user, the alias is what is saved. Codex has no runner yet.
export const MODEL_PROVIDERS = [
  {
    id: 'claude', name: 'Claude', by: 'Anthropic', available: true,
    models: [
      { value: 'fable', name: 'Fable', version: '5.2', id: 'claude-fable-5-2', text: 'The most capable model, for the hardest plans and reviews' },
      { value: 'opus', name: 'Opus', version: '5.5', id: 'claude-opus-5-5', text: 'Thinks deepest: planning, fixing, judging' },
      { value: 'sonnet', name: 'Sonnet', version: '5.5', id: 'claude-sonnet-5-5', text: 'Balanced, good for most work' },
      { value: 'haiku', name: 'Haiku', version: '5.5', id: 'claude-haiku-5-5', text: 'Fastest and cheapest: fetching a ticket, simple steps' },
    ],
  },
  { id: 'codex', name: 'Codex', by: 'OpenAI', available: false, note: 'forge runs every step inside Claude Code for now', models: [] },
];
const MODEL_ID = /^claude-[a-z0-9.-]+$/;
const STEP_ID = /^[a-z][a-z0-9-]*$/;

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

const workflowsDir = (root) => join(root, '.forge', 'workflows');

export function workflowFile(root, name) {
  if (!WORKFLOW_NAME.test(name || '')) throw new Error(`invalid workflow name "${name}": lowercase letters, digits, hyphens`);
  return join(workflowsDir(root), `${name}.json`);
}

// Every workflow of a project, sorted by name. A file that is not valid JSON is left out here and
// reported by `workflow.mjs check`.
export function listWorkflows(root) {
  const dir = workflowsDir(root);
  if (!existsSync(dir)) return [];
  const found = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const name = basename(file, '.json');
    if (!WORKFLOW_NAME.test(name)) continue;
    try {
      found.push({ name, path: join(dir, file), workflow: JSON.parse(readFileSync(join(dir, file), 'utf8')) });
    } catch { /* unreadable file: reported by workflow.mjs check */ }
  }
  return found;
}

export function saveWorkflow(root, name, workflow) {
  const path = workflowFile(root, name);
  mkdirSync(workflowsDir(root), { recursive: true });
  writeFileSync(path, JSON.stringify(workflow, null, 2) + '\n');
  return path;
}

export function deleteWorkflow(root, name) {
  const found = listWorkflows(root).find((w) => w.name === name);
  if (!found) throw new Error(`no workflow named "${name}"`);
  unlinkSync(found.path);
}

// The templates shipped with forge (templates/workflows/), offered when creating a workflow.
export function listPresets() {
  const dir = join(PLUGIN_ROOT, 'templates', 'workflows');
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    const workflow = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    return { id: basename(f, '.json'), name: workflow.name || basename(f, '.json'), description: workflow.description || '', workflow };
  });
}

// ---------------------------------------------------------------------------------------------
// Which workflow a run follows
// ---------------------------------------------------------------------------------------------

// What /forge:run was given: a merge request (!12, a merge_requests or pull URL), a description in
// words (text with spaces that is not a link: a workflow that creates the ticket) or a ticket.
export function inputOf(ref) {
  const s = String(ref).trim();
  if (/merge_requests\/\d+|\/pull\/\d+|^!\d+$/.test(s)) return 'merge-request';
  if (/\s/.test(s) && !/^https?:\/\//.test(s)) return 'text';
  return 'ticket';
}

// The one asked for by name; otherwise the only one that starts from this kind of input; otherwise
// the project's default among those. Returns the workflow or { error }.
export function pickWorkflow(root, config, { name, ref }) {
  const all = listWorkflows(root);
  const names = all.map((w) => w.name).join(', ');
  if (!all.length) return { error: 'this project has no workflow yet. Create one with /forge:workflow or forge ui.' };
  if (name) return all.find((w) => w.name === name) || { error: `no workflow named "${name}". Available: ${names}` };

  const kind = inputOf(ref);
  const fitting = all.filter((w) => (w.workflow.input || 'ticket') === kind);
  if (fitting.length === 1) return fitting[0];
  const byDefault = fitting.find((w) => w.name === config.workflows?.default);
  if (byDefault) return byDefault;
  if (!fitting.length) return { error: `no workflow starts from a ${kind}. Available: ${names}. Pass --workflow <name>.` };
  return { error: `several workflows start from a ${kind}: ${fitting.map((w) => w.name).join(', ')}. Pass --workflow <name>, or set one as default in forge ui.` };
}

// "path": the repository a workflow works on, when it is not this project (e.g. "../backend" for the
// backend workflow of a frontend). Relative to this project, absolute, or starting with "~/".
export function resolveFolder(root, folder) {
  return resolve(root, String(folder).replace(/^~(?=\/|$)/, homedir()));
}

export const workflowHome = (root, workflow) => (workflow?.path?.trim() ? resolveFolder(root, workflow.path.trim()) : root);

// ---------------------------------------------------------------------------------------------
// Validation: a list of errors in plain words, empty when the workflow is valid
// ---------------------------------------------------------------------------------------------

export function validateWorkflow(workflow) {
  if (!workflow || typeof workflow !== 'object') return ['workflow must be a JSON object'];
  const errors = [];
  if (workflow.version !== 2) errors.push('version must be 2');
  if (workflow.input !== undefined && !INPUT_VALUES.includes(workflow.input)) errors.push(`input must be ${INPUT_VALUES.join(' | ')}`);
  if (workflow.notes !== undefined && typeof workflow.notes !== 'string') errors.push('notes must be text');
  if (workflow.path !== undefined && typeof workflow.path !== 'string') errors.push('path must be the folder of a repository');
  if (!Array.isArray(workflow.steps) || workflow.steps.length === 0) errors.push('steps must be a non-empty array');

  const steps = Array.isArray(workflow.steps) ? workflow.steps : [];
  const positionOf = new Map();
  steps.forEach((step, i) => errors.push(...stepErrors(step, i, positionOf)));

  const loops = workflow.loops ?? [];
  if (!Array.isArray(loops)) errors.push('loops must be an array');
  const loopOfFix = new Map();
  (Array.isArray(loops) ? loops : []).forEach((loop, i) => errors.push(...loopErrors(loop, i, steps, positionOf, loopOfFix)));
  return errors;
}

// Also records each valid step id and its position in positionOf, for the loops.
function stepErrors(step, i, positionOf) {
  const at = `steps[${i}]${step?.id ? ` (${step.id})` : ''}`;
  if (!step || typeof step !== 'object') return [`${at} must be an object`];
  const errors = [];
  if (!STEP_ID.test(step.id || '')) errors.push(`${at}.id must be lowercase letters, digits or hyphens`);
  else if (positionOf.has(step.id)) errors.push(`${at}.id "${step.id}" is used twice`);
  else positionOf.set(step.id, i);
  if (!step.skill || typeof step.skill !== 'string') errors.push(`${at}.skill is required (a skill name such as forge:verify or my-skill)`);
  if (step.context !== undefined && !CONTEXT_VALUES.includes(step.context)) errors.push(`${at}.context must be ${CONTEXT_VALUES.join(' | ')}`);
  if (step.stop !== undefined && !STOP_VALUES.includes(step.stop)) errors.push(`${at}.stop must be ${STOP_VALUES.join(' | ')}`);
  if (step.when !== undefined && !WHEN_VALUES.includes(step.when)) errors.push(`${at}.when must be ${WHEN_VALUES.join(' | ')}`);
  if (step.model !== undefined && !MODEL_ALIASES.includes(step.model) && !MODEL_ID.test(step.model)) errors.push(`${at}.model must be ${MODEL_ALIASES.join(' | ')} or a full model id (claude-…)`);
  if (step.effort !== undefined && !EFFORT_VALUES.includes(step.effort)) errors.push(`${at}.effort must be ${EFFORT_VALUES.join(' | ')}`);
  if (step.verdict !== undefined && typeof step.verdict !== 'boolean') errors.push(`${at}.verdict must be true or false`);
  if (step.map !== undefined && typeof step.map !== 'boolean') errors.push(`${at}.map must be true or false`);
  if (step.outputs !== undefined && !(Array.isArray(step.outputs) && step.outputs.every((o) => typeof o === 'string'))) errors.push(`${at}.outputs must be a list of paths`);
  if (step.notes !== undefined && typeof step.notes !== 'string') errors.push(`${at}.notes must be text`);
  if (step.rules !== undefined && !Array.isArray(step.rules)) errors.push(`${at}.rules must be a list`);
  (Array.isArray(step.rules) ? step.rules : []).forEach((rule, j) => errors.push(...ruleErrors(rule, `${at}.rules[${j}]`)));
  for (const [, name] of String(step.args || '').matchAll(/\{(\w+)\}/g)) {
    if (!PLACEHOLDERS.includes(name)) errors.push(`${at}.args uses unknown placeholder {${name}} (allowed: ${PLACEHOLDERS.map((p) => `{${p}}`).join(' ')})`);
  }
  return errors;
}

// A special case: "if <situation in words>, then switch to another workflow or stop".
function ruleErrors(rule, at) {
  const errors = [];
  if (!rule || typeof rule.if !== 'string' || !rule.if.trim()) errors.push(`${at}.if must describe the situation in words`);
  if (!RULE_THEN.includes(rule?.then)) errors.push(`${at}.then must be ${RULE_THEN.join(' | ')}`);
  if (rule?.then === 'switch' && !WORKFLOW_NAME.test(rule.workflow || '')) errors.push(`${at}.workflow must name the workflow to switch to`);
  if (rule?.ask !== undefined && typeof rule.ask !== 'boolean') errors.push(`${at}.ask must be true or false`);
  return errors;
}

// A retry loop: its checks must be checks (verdict: true) placed before its fix step, and a fix step
// belongs to one loop only. loopOfFix records which loop owns each fix step.
function loopErrors(loop, i, steps, positionOf, loopOfFix) {
  const at = `loops[${i}]${loop?.id ? ` (${loop.id})` : ''}`;
  const errors = [];
  if (!STEP_ID.test(loop?.id || '')) errors.push(`${at}.id is required`);
  if (!Array.isArray(loop?.checks) || loop.checks.length === 0) return [...errors, `${at}.checks must list at least one step id`];
  if (!positionOf.has(loop.fix)) return [...errors, `${at}.fix must be the id of an existing step`];
  if (!Number.isInteger(loop.max) || loop.max < 1 || loop.max > 5) errors.push(`${at}.max must be an integer between 1 and 5`);
  if (loopOfFix.has(loop.fix)) errors.push(`${at}.fix "${loop.fix}" is already the fix step of loop ${loopOfFix.get(loop.fix)}`);
  loopOfFix.set(loop.fix, loop.id);

  const fixAt = positionOf.get(loop.fix);
  if (steps[fixAt]?.verdict) errors.push(`${at}.fix "${loop.fix}" cannot be a verdict step`);
  for (const check of loop.checks) {
    if (!positionOf.has(check)) {
      errors.push(`${at}.checks: "${check}" is not a step id`);
      continue;
    }
    if (!steps[positionOf.get(check)].verdict) errors.push(`${at}.checks: "${check}" must have "verdict": true to be looped on`);
    if (positionOf.get(check) > fixAt) errors.push(`${at}.checks: "${check}" must come before its fix step "${loop.fix}"`);
  }
  return errors;
}

// What a workflow points to outside itself: its path, and the workflows its special cases switch to.
// Checked apart from validateWorkflow so a workflow can be saved before the one it points to exists.
export function ruleTargetErrors(workflow, name, root) {
  const errors = [];
  if (!root) return errors;
  const home = workflowHome(root, workflow);
  if (home !== root && !existsSync(join(home, '.forge', 'config.json'))) errors.push(`its path is ${workflow.path}, where forge is not installed: run forge install there`);
  const existing = listWorkflows(root).map((w) => w.name);
  for (const step of workflow?.steps || []) {
    for (const rule of step.rules || []) {
      if (rule.then !== 'switch') continue;
      if (rule.workflow === name) errors.push(`step ${step.id}: a rule switches to this same workflow`);
      else if (!existing.includes(rule.workflow)) errors.push(`step ${step.id}: a rule switches to "${rule.workflow}", which does not exist`);
    }
  }
  return errors;
}
