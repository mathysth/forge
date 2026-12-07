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
