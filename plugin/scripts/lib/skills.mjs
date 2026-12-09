// Every skill a workflow step can use on this machine: forge's own, the project's, the user's, and
// those of the other Claude Code plugins that are enabled. Read by `workflow.mjs skills` (for
// /forge:workflow) and by the web editor's left panel. A skill is { name, description, origin, path }.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { PLUGIN_ROOT } from './config.mjs';

export function listSkills(root) {
  const home = homedir();
  const found = [
    ...skillsIn(join(PLUGIN_ROOT, 'skills'), 'forge:', 'forge'),
    ...(root ? skillsIn(join(root, '.claude', 'skills'), '', 'project skills') : []),
    ...(root ? skillsIn(join(root, '.claude', 'commands'), '', 'project commands') : []),
    ...skillsIn(join(home, '.claude', 'skills'), '', 'user skills'),
    ...skillsIn(join(home, '.claude', 'commands'), '', 'user commands'),
    ...enabledPluginSkills(root),
  ];
  // The first one found wins: forge's, then the project's, then the user's, then the plugins'.
  const seen = new Set();
  return found.filter((s) => (seen.has(s.name) ? false : seen.add(s.name)));
}

// The subagents a fresh-context step can run as: forge's, the project's, the user's and those of the
// enabled plugins. An agent is { name, description, origin, path }.
export function listAgents(root) {
  const home = homedir();
  const found = [
    ...agentsIn(join(PLUGIN_ROOT, 'agents'), 'forge:', 'forge'),
    ...(root ? agentsIn(join(root, '.claude', 'agents'), '', 'project') : []),
    ...agentsIn(join(home, '.claude', 'agents'), '', 'yours'),
    ...enabledPlugins(root).flatMap(({ plugin, installPath }) => agentsIn(join(installPath, 'agents'), `${plugin}:`, `plugin ${plugin}`)),
  ];
  const seen = new Set();
  return found.filter((a) => (seen.has(a.name) ? false : seen.add(a.name)));
}

function agentsIn(dir, prefix, origin) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => {
      const meta = readFrontMatter(join(dir, e.name));
      return { name: `${prefix}${meta.name || basename(e.name, '.md')}`, description: meta.description || '', origin, path: join(dir, e.name) };
    });
}

const enabledPluginSkills = (root) => enabledPlugins(root).flatMap(({ plugin, installPath }) => pluginSkills(installPath, plugin));

function enabledPlugins(root) {
  const index = join(homedir(), '.claude', 'plugins', 'installed_plugins.json');
  if (!existsSync(index)) return [];
  const found = [];
  try {
    const disabled = disabledPlugins(root);
    const installed = JSON.parse(readFileSync(index, 'utf8')).plugins || {};
    for (const [key, entries] of Object.entries(installed)) {
      const plugin = key.split('@')[0];
      if (plugin === 'forge' || disabled.has(key)) continue;
      const entry = Array.isArray(entries) ? entries[0] : entries;
      if (entry?.installPath) found.push({ plugin, installPath: entry.installPath });
    }
  } catch { /* unreadable plugin index: skip */ }
  return found;
}

// Plugins turned off in the user's or the project's Claude Code settings.
function disabledPlugins(root) {
  const files = [join(homedir(), '.claude', 'settings.json')];
  if (root) files.push(join(root, '.claude', 'settings.json'), join(root, '.claude', 'settings.local.json'));
  const enabled = {};
  for (const file of files) {
    try {
      Object.assign(enabled, JSON.parse(readFileSync(file, 'utf8')).enabledPlugins || {});
    } catch { /* missing or unreadable settings: skip */ }
  }
  return new Set(Object.keys(enabled).filter((k) => enabled[k] === false));
}

// A plugin lists its skill and command folders in its manifest; without one, ./skills and ./commands.
function pluginSkills(installPath, plugin) {
  let manifest = {};
  try {
    manifest = JSON.parse(readFileSync(join(installPath, '.claude-plugin', 'plugin.json'), 'utf8'));
  } catch { /* no manifest: default layout */ }
  const asList = (value, fallback) => (value === undefined ? [fallback] : [value].flat()).filter((x) => typeof x === 'string');
  const prefix = `${plugin}:`;
  return [
    ...asList(manifest.skills, './skills').flatMap((p) => skillsIn(join(installPath, p), prefix, `plugin ${plugin}`)),
    ...asList(manifest.commands, './commands').flatMap((p) => skillsIn(join(installPath, p), prefix, `plugin ${plugin} commands`)),
  ];
}

// A folder is either one skill (it has a SKILL.md), or holds skills in subfolders. Command folders
// also hold commands as plain .md files.
function skillsIn(dir, prefix, origin) {
  if (!existsSync(dir)) return [];
  const single = skillAt(dir, prefix, origin);
  if (single) return [single];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const skill = skillAt(join(dir, entry.name), prefix, origin);
      if (skill) found.push(skill);
    } else if (entry.isFile() && entry.name.endsWith('.md') && origin.endsWith('commands')) {
      const meta = readFrontMatter(join(dir, entry.name));
      found.push({ name: `${prefix}${basename(entry.name, '.md')}`, description: meta.description || '', origin, path: join(dir, entry.name) });
    }
  }
  return found;
}

function skillAt(dir, prefix, origin) {
  const file = join(dir, 'SKILL.md');
  if (!existsSync(file)) return null;
  const meta = readFrontMatter(file);
  return { name: `${prefix}${meta.name || basename(dir)}`, description: meta.description || '', origin, path: file };
}

// name and description from the "---" block at the top of a skill or command file.
function readFrontMatter(path) {
  try {
    const block = readFileSync(path, 'utf8').match(/^---\n([\s\S]*?)\n---/)?.[1] || '';
    const field = (key) => block.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1]?.replace(/^["']|["']$/g, '').trim();
    return { name: field('name'), description: field('description') || '' };
  } catch {
    return {};
  }
}
