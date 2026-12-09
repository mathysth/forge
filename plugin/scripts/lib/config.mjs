// Where forge is installed and how a project is configured. Shared by every script and hook.
//
// A project uses forge when it has .forge/config.json. Its settings are laid over the defaults of
// templates/config.json: a key the project does not set keeps its default (a list is replaced whole).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The folder forge runs from: the Claude Code plugin, a global npm install or a clone.
export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// The closest folder, from start upwards, that has .forge/config.json; null when there is none.
export function findProjectRoot(start = process.cwd()) {
  let dir = resolve(start);
  while (true) {
    if (existsSync(join(dir, '.forge', 'config.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`forge: cannot parse ${path}: ${err.message}`);
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Objects merge key by key; anything else (text, number, list) from `over` replaces `base`.
function merge(base, over) {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}

export function loadConfig(root) {
  const defaults = readJson(join(PLUGIN_ROOT, 'templates', 'config.json'));
  const project = readJson(join(root, '.forge', 'config.json'));
  return merge(defaults, project);
}

// The JSON Claude Code sends to a hook on stdin; {} when there is none or it is not JSON.
export function readStdinJson() {
  try {
    const raw = readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export const TRACKER_VIA = { gitlab: ['cli', 'api', 'mcp'], github: ['cli', 'api', 'mcp'], linear: ['api', 'mcp'], jira: ['api', 'mcp'] };
export const RUNTIME_KINDS = ['none', 'browser', 'api', 'cli'];

// What the web app may write: the shape forge reads, nothing more. Empty list when it is fine.
export function configErrors(config) {
  const errors = [];
  if (!isPlainObject(config)) return ['the config must be an object'];
  const tickets = config.tickets || {};
  if (!['file', ...Object.keys(TRACKER_VIA)].includes(tickets.source)) errors.push(`tickets.source must be one of file, ${Object.keys(TRACKER_VIA).join(', ')}`);
  for (const [name, values] of Object.entries(TRACKER_VIA)) {
    const via = tickets[name]?.via;
    if (via !== undefined && !values.includes(via)) errors.push(`tickets.${name}.via must be ${values.join(' | ')}`);
  }
  if (typeof config.branch?.base !== 'string' || !config.branch.base.trim()) errors.push('branch.base must name a branch');
  if (config.learn && typeof config.learn.auto !== 'boolean') errors.push('learn.auto must be true or false');
  if (config.worktree && typeof config.worktree.enabled !== 'boolean') errors.push('worktree.enabled must be true or false');
  if (config.runtime && !RUNTIME_KINDS.includes(config.runtime.kind)) errors.push(`runtime.kind must be ${RUNTIME_KINDS.join(' | ')}`);
  for (const [i, check] of (config.checks?.on_edit || []).entries()) {
    if (typeof check?.run !== 'string' || !check.run.trim()) errors.push(`checks.on_edit[${i}].run must be a command`);
    if (check?.match !== undefined) {
      try {
        new RegExp(check.match);
      } catch {
        errors.push(`checks.on_edit[${i}].match is not a valid regular expression`);
      }
    }
  }
  for (const [i, check] of (config.checks?.verify || []).entries()) {
    if (typeof check?.run !== 'string' || !check.run.trim()) errors.push(`checks.verify[${i}].run must be a command`);
  }
  if (config.git?.blocked && !(Array.isArray(config.git.blocked) && config.git.blocked.every((b) => typeof b === 'string'))) errors.push('git.blocked must be a list of git commands');
  return errors;
}

// The project's file keeps only what differs from forge's defaults, plus what it already set, so a
// default that changes in a later forge version still reaches the project.
export function withoutDefaults(config, defaults, existing = {}) {
  if (!isPlainObject(config) || !isPlainObject(defaults)) return config;
  const out = {};
  for (const [key, value] of Object.entries(config)) {
    const kept = isPlainObject(value) && isPlainObject(defaults[key])
      ? withoutDefaults(value, defaults[key], isPlainObject(existing[key]) ? existing[key] : {})
      : value;
    const same = JSON.stringify(value) === JSON.stringify(defaults[key]);
    if (key in existing || !same) {
      if (!isPlainObject(kept) || Object.keys(kept).length || key in existing) out[key] = kept;
    }
  }
  return out;
}

export const defaultConfig = () => readJson(join(PLUGIN_ROOT, 'templates', 'config.json'));
