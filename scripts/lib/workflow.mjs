import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { PLUGIN_ROOT } from './config.mjs';

export const STOP_VALUES = ['never', 'if-questions', 'always'];
export const CONTEXT_VALUES = ['main', 'fresh'];
export const WHEN_VALUES = ['always', 'runtime'];
export const PLACEHOLDERS = ['input', 'failed_reports', 'ticket_ref', 'ticket_id', 'run_dir', 'base', 'project_root'];
export const INPUT_VALUES = ['ticket', 'merge-request'];
export const WORKFLOW_NAME = /^[a-z][a-z0-9-]{0,39}$/;
export const RULE_THEN = ['switch', 'stop'];

const workflowsDir = (root) => join(root, '.forge', 'workflows');
const legacyPath = (root) => join(root, '.forge', 'workflow.json');

export function workflowFile(root, name) {
  if (!WORKFLOW_NAME.test(name || '')) throw new Error(`invalid workflow name "${name}": lowercase letters, digits, hyphens`);
  return join(workflowsDir(root), `${name}.json`);
}

export function listWorkflows(root) {
  const out = [];
  const dir = workflowsDir(root);
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const name = basename(f, '.json');
      if (!WORKFLOW_NAME.test(name)) continue;
      try {
        out.push({ name, path: join(dir, f), workflow: JSON.parse(readFileSync(join(dir, f), 'utf8')) });
      } catch { /* unreadable file: reported by workflow.mjs check */ }
    }
  }
  if (existsSync(legacyPath(root)) && !out.some((w) => w.name === 'default')) {
    out.unshift({ name: 'default', path: legacyPath(root), workflow: JSON.parse(readFileSync(legacyPath(root), 'utf8')) });
  }
  return out;
}

export function readWorkflow(root, name) {
  return listWorkflows(root).find((w) => w.name === name)?.workflow || null;
}

export function saveWorkflow(root, name, wf) {
  const path = workflowFile(root, name);
  mkdirSync(workflowsDir(root), { recursive: true });
  if (existsSync(legacyPath(root))) {
    if (name !== 'default' && !existsSync(workflowFile(root, 'default'))) renameSync(legacyPath(root), workflowFile(root, 'default'));
    else unlinkSync(legacyPath(root));
  }
  writeFileSync(path, JSON.stringify(wf, null, 2) + '\n');
  return path;
}

export function deleteWorkflow(root, name) {
  const w = listWorkflows(root).find((x) => x.name === name);
  if (!w) throw new Error(`no workflow named "${name}"`);
  unlinkSync(w.path);
}

export const inputOf = (ref) => (/merge_requests\/\d+|\/pull\/\d+|^!\d+$/.test(String(ref)) ? 'merge-request' : 'ticket');

// Which workflow a run uses: the one asked for, else the only one fitting the input kind,
// else the configured default among those.
export function pickWorkflow(root, config, { name, ref }) {
  const all = listWorkflows(root);
  const names = all.map((w) => w.name).join(', ');
  if (!all.length) return { error: 'this project has no workflow yet. Create one with /forge:workflow or forge ui.' };
  if (name) {
    const w = all.find((x) => x.name === name);
    return w || { error: `no workflow named "${name}". Available: ${names}` };
  }
  const kind = inputOf(ref);
  const fit = all.filter((w) => (w.workflow.input || 'ticket') === kind);
  if (fit.length === 1) return fit[0];
  const def = fit.find((w) => w.name === config.workflows?.default);
  if (def) return def;
  if (!fit.length) return { error: `no workflow starts from a ${kind}. Available: ${names}. Pass --workflow <name>.` };
  return { error: `several workflows start from a ${kind}: ${fit.map((w) => w.name).join(', ')}. Pass --workflow <name>, or set one as default in forge ui.` };
}

export function validateWorkflow(wf) {
  const errors = [];
  if (!wf || typeof wf !== 'object') return ['workflow must be a JSON object'];
  if (wf.version !== 2) errors.push('version must be 2');
  if (wf.input !== undefined && !INPUT_VALUES.includes(wf.input)) errors.push(`input must be ${INPUT_VALUES.join(' | ')}`);
  if (wf.notes !== undefined && typeof wf.notes !== 'string') errors.push('notes must be text');
  if (wf.folder !== undefined && typeof wf.folder !== 'string') errors.push('folder must be the path of a repository');
  if (!Array.isArray(wf.steps) || wf.steps.length === 0) errors.push('steps must be a non-empty array');
  const steps = Array.isArray(wf.steps) ? wf.steps : [];
  const index = new Map();

  steps.forEach((s, i) => {
    const at = `steps[${i}]${s?.id ? ` (${s.id})` : ''}`;
    if (!s || typeof s !== 'object') return errors.push(`${at} must be an object`);
    if (!/^[a-z][a-z0-9-]*$/.test(s.id || '')) errors.push(`${at}.id must be lowercase letters, digits or hyphens`);
    else if (index.has(s.id)) errors.push(`${at}.id "${s.id}" is used twice`);
    else index.set(s.id, i);
    if (!s.skill || typeof s.skill !== 'string') errors.push(`${at}.skill is required (a skill name such as forge:verify or my-skill)`);
    if (s.context !== undefined && !CONTEXT_VALUES.includes(s.context)) errors.push(`${at}.context must be ${CONTEXT_VALUES.join(' | ')}`);
    if (s.stop !== undefined && !STOP_VALUES.includes(s.stop)) errors.push(`${at}.stop must be ${STOP_VALUES.join(' | ')}`);
    if (s.when !== undefined && !WHEN_VALUES.includes(s.when)) errors.push(`${at}.when must be ${WHEN_VALUES.join(' | ')}`);
    if (s.verdict !== undefined && typeof s.verdict !== 'boolean') errors.push(`${at}.verdict must be true or false`);
    if (s.outputs !== undefined && !(Array.isArray(s.outputs) && s.outputs.every((o) => typeof o === 'string'))) errors.push(`${at}.outputs must be a list of paths`);
    if (s.notes !== undefined && typeof s.notes !== 'string') errors.push(`${at}.notes must be text`);
    if (s.rules !== undefined && !Array.isArray(s.rules)) errors.push(`${at}.rules must be a list`);
    (Array.isArray(s.rules) ? s.rules : []).forEach((r, j) => {
      const rat = `${at}.rules[${j}]`;
      if (!r || typeof r.if !== 'string' || !r.if.trim()) errors.push(`${rat}.if must describe the situation in words`);
      if (!RULE_THEN.includes(r?.then)) errors.push(`${rat}.then must be ${RULE_THEN.join(' | ')}`);
      if (r?.then === 'switch' && !WORKFLOW_NAME.test(r.workflow || '')) errors.push(`${rat}.workflow must name the workflow to switch to`);
      if (r?.ask !== undefined && typeof r.ask !== 'boolean') errors.push(`${rat}.ask must be true or false`);
    });
    for (const [, name] of String(s.args || '').matchAll(/\{(\w+)\}/g)) {
      if (!PLACEHOLDERS.includes(name)) errors.push(`${at}.args uses unknown placeholder {${name}} (allowed: ${PLACEHOLDERS.map((p) => `{${p}}`).join(' ')})`);
    }
  });

  const loops = wf.loops ?? [];
  if (!Array.isArray(loops)) errors.push('loops must be an array');
  const fixOwners = new Map();
  (Array.isArray(loops) ? loops : []).forEach((l, i) => {
    const at = `loops[${i}]${l?.id ? ` (${l.id})` : ''}`;
    if (!/^[a-z][a-z0-9-]*$/.test(l?.id || '')) errors.push(`${at}.id is required`);
    if (!Array.isArray(l?.checks) || l.checks.length === 0) return errors.push(`${at}.checks must list at least one step id`);
    if (!index.has(l.fix)) return errors.push(`${at}.fix must be the id of an existing step`);
    if (!Number.isInteger(l.max) || l.max < 1 || l.max > 5) errors.push(`${at}.max must be an integer between 1 and 5`);
    if (fixOwners.has(l.fix)) errors.push(`${at}.fix "${l.fix}" is already the fix step of loop ${fixOwners.get(l.fix)}`);
    fixOwners.set(l.fix, l.id);
    const fixAt = index.get(l.fix);
    if (steps[fixAt]?.verdict) errors.push(`${at}.fix "${l.fix}" cannot be a verdict step`);
    for (const c of l.checks) {
      if (!index.has(c)) errors.push(`${at}.checks: "${c}" is not a step id`);
      else {
        if (!steps[index.get(c)].verdict) errors.push(`${at}.checks: "${c}" must have "verdict": true to be looped on`);
        if (index.get(c) > fixAt) errors.push(`${at}.checks: "${c}" must come before its fix step "${l.fix}"`);
      }
    }
  });
  return errors;
}

// "folder": the repository a workflow works on, when it is not this project (e.g. "../backend" for the
// backend workflow of a frontend). Relative to this project, absolute, or starting with "~/".
export function resolveFolder(root, folder) {
  return resolve(root, String(folder).replace(/^~(?=\/|$)/, homedir()));
}

export const workflowHome = (root, wf) => (wf?.folder?.trim() ? resolveFolder(root, wf.folder.trim()) : root);

// What a workflow points to outside itself: its folder, and the workflows its special cases switch to.
// Checked apart from validateWorkflow so a workflow can be saved before the one it points to exists.
export function ruleTargetErrors(wf, name, root) {
  const errors = [];
  if (!root) return errors;
  const home = workflowHome(root, wf);
  if (home !== root && !existsSync(join(home, '.forge', 'config.json'))) errors.push(`it runs in ${wf.folder}, where forge is not installed: run forge install there`);
  const here = listWorkflows(root).map((w) => w.name);
  for (const s of wf?.steps || []) {
    for (const r of s.rules || []) {
      if (r.then !== 'switch') continue;
      if (r.workflow === name) errors.push(`step ${s.id}: a rule switches to this same workflow`);
      else if (!here.includes(r.workflow)) errors.push(`step ${s.id}: a rule switches to "${r.workflow}", which does not exist`);
    }
  }
  return errors;
}

function readFrontMatter(path) {
  try {
    const raw = readFileSync(path, 'utf8');
    const fm = raw.match(/^---\n([\s\S]*?)\n---/)?.[1] || '';
    const field = (k) => fm.match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1]?.replace(/^["']|["']$/g, '').trim();
    return { name: field('name'), description: field('description') || '' };
  } catch {
    return {};
  }
}

function skillAt(dir, prefix, origin) {
  const file = join(dir, 'SKILL.md');
  if (!existsSync(file)) return null;
  const fm = readFrontMatter(file);
  return { name: `${prefix}${fm.name || basename(dir)}`, description: fm.description || '', origin, path: file };
}

function skillsIn(dir, prefix, origin) {
  if (!existsSync(dir)) return [];
  const one = skillAt(dir, prefix, origin);
  if (one) return [one];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const skill = skillAt(join(dir, entry.name), prefix, origin);
      if (skill) out.push(skill);
    } else if (entry.isFile() && entry.name.endsWith('.md') && origin.endsWith('commands')) {
      const fm = readFrontMatter(join(dir, entry.name));
      out.push({ name: `${prefix}${basename(entry.name, '.md')}`, description: fm.description || '', origin, path: join(dir, entry.name) });
    }
  }
  return out;
}

const asList = (v, fallback) => (v === undefined ? [fallback] : [v].flat()).filter((x) => typeof x === 'string');

function pluginSkills(installPath, plugin) {
  let manifest = {};
  try {
    manifest = JSON.parse(readFileSync(join(installPath, '.claude-plugin', 'plugin.json'), 'utf8'));
  } catch { /* no manifest: default layout */ }
  const prefix = `${plugin}:`;
  return [
    ...asList(manifest.skills, './skills').flatMap((p) => skillsIn(join(installPath, p), prefix, `plugin ${plugin}`)),
    ...asList(manifest.commands, './commands').flatMap((p) => skillsIn(join(installPath, p), prefix, `plugin ${plugin} commands`)),
  ];
}

function disabledPlugins(root) {
  const files = [join(homedir(), '.claude', 'settings.json')];
  if (root) files.push(join(root, '.claude', 'settings.json'), join(root, '.claude', 'settings.local.json'));
  const state = {};
  for (const f of files) {
    try {
      Object.assign(state, JSON.parse(readFileSync(f, 'utf8')).enabledPlugins || {});
    } catch { /* missing or unreadable settings: skip */ }
  }
  return new Set(Object.keys(state).filter((k) => state[k] === false));
}

export function listSkills(root) {
  const home = homedir();
  const found = [
    ...skillsIn(join(PLUGIN_ROOT, 'skills'), 'forge:', 'forge'),
    ...(root ? skillsIn(join(root, '.claude', 'skills'), '', 'project skills') : []),
    ...(root ? skillsIn(join(root, '.claude', 'commands'), '', 'project commands') : []),
    ...skillsIn(join(home, '.claude', 'skills'), '', 'user skills'),
    ...skillsIn(join(home, '.claude', 'commands'), '', 'user commands'),
  ];
  const installed = join(home, '.claude', 'plugins', 'installed_plugins.json');
  if (existsSync(installed)) {
    try {
      const disabled = disabledPlugins(root);
      const data = JSON.parse(readFileSync(installed, 'utf8'));
      for (const [key, entries] of Object.entries(data.plugins || {})) {
        const plugin = key.split('@')[0];
        if (plugin === 'forge' || disabled.has(key)) continue;
        const entry = Array.isArray(entries) ? entries[0] : entries;
        if (entry?.installPath) found.push(...pluginSkills(entry.installPath, plugin));
      }
    } catch { /* unreadable plugin index: skip */ }
  }
  const seen = new Set();
  return found.filter((s) => (seen.has(s.name) ? false : seen.add(s.name)));
}

export function listPresets() {
  const dir = join(PLUGIN_ROOT, 'templates', 'workflows');
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    const wf = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    return { id: basename(f, '.json'), name: wf.name || basename(f, '.json'), description: wf.description || '', workflow: wf };
  });
}
