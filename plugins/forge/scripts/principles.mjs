#!/usr/bin/env node
// Resolve the design principles active in this project.
//   principles.mjs list        names, titles and resolved file paths (JSON)
//   principles.mjs show        concatenated text of every active principle
// Names come from config.principles. A file in .forge/principles/<name>.md overrides or adds to the
// ones shipped in the plugin's principles/ directory.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PLUGIN_ROOT, findProjectRoot, loadConfig } from './lib/config.mjs';

const root = findProjectRoot();
if (!root) {
  process.stderr.write('forge: no .forge/config.json found\n');
  process.exit(1);
}
const config = loadConfig(root);
const names = config.principles || [];

function resolvePrinciple(name) {
  const project = join(root, '.forge', 'principles', `${name}.md`);
  if (existsSync(project)) return project;
  const shipped = join(PLUGIN_ROOT, 'principles', `${name}.md`);
  return existsSync(shipped) ? shipped : null;
}

const resolved = names.map((name) => {
  const path = resolvePrinciple(name);
  const title = path ? readFileSync(path, 'utf8').match(/^title:\s*(.+)$/m)?.[1] : null;
  return { name, title, path };
});

const cmd = process.argv[2] || 'list';
if (cmd === 'list') {
  const available = [
    ...readdirSync(join(PLUGIN_ROOT, 'principles')).filter((f) => f.endsWith('.md')),
    ...(existsSync(join(root, '.forge', 'principles')) ? readdirSync(join(root, '.forge', 'principles')).filter((f) => f.endsWith('.md')) : []),
  ].map((f) => basename(f, '.md'));
  process.stdout.write(JSON.stringify({ active: resolved, available: [...new Set(available)] }, null, 2) + '\n');
} else if (cmd === 'show') {
  const missing = resolved.filter((p) => !p.path);
  if (missing.length) process.stderr.write(`forge: unknown principles ignored: ${missing.map((p) => p.name).join(', ')}\n`);
  for (const p of resolved.filter((x) => x.path)) process.stdout.write(`${readFileSync(p.path, 'utf8').trim()}\n\n`);
} else {
  process.stderr.write('usage: principles.mjs list|show\n');
  process.exit(1);
}
