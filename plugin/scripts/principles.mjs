#!/usr/bin/env node
// principles.mjs: the design principles agents apply while coding and that forge:design checks.
// The project lists them by name in config.principles (["solid"] by default). Each one is a Markdown
// file: .forge/principles/<name>.md in the project, else principles/<name>.md shipped with forge. A
// project file with the same name replaces the shipped one.
//
// Commands:
//   principles.mjs list    the active principles (name, title, file) and every available name, as JSON
//   principles.mjs show    the text of every active principle, one after the other
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fail, printJson } from './lib/cli.mjs';
import { PLUGIN_ROOT, findProjectRoot, loadConfig } from './lib/config.mjs';

const root = findProjectRoot() || fail('forge: no .forge/config.json found');
const projectDir = join(root, '.forge', 'principles');
const shippedDir = join(PLUGIN_ROOT, 'principles');

const active = (loadConfig(root).principles || []).map((name) => {
  const path = fileOf(name);
  const title = path ? readFileSync(path, 'utf8').match(/^title:\s*(.+)$/m)?.[1] : null;
  return { name, title, path };
});

function fileOf(name) {
  const inProject = join(projectDir, `${name}.md`);
  if (existsSync(inProject)) return inProject;
  const shipped = join(shippedDir, `${name}.md`);
  return existsSync(shipped) ? shipped : null;
}

const markdownNames = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => basename(f, '.md')) : []);

switch (process.argv[2] || 'list') {
  case 'list':
    printJson({ active, available: [...new Set([...markdownNames(shippedDir), ...markdownNames(projectDir)])] });
    break;
  case 'show': {
    const unknown = active.filter((p) => !p.path);
    if (unknown.length) process.stderr.write(`forge: unknown principles ignored: ${unknown.map((p) => p.name).join(', ')}\n`);
    for (const p of active.filter((x) => x.path)) process.stdout.write(`${readFileSync(p.path, 'utf8').trim()}\n\n`);
    break;
  }
  default:
    fail('usage: principles.mjs list|show');
}
