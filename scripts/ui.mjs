#!/usr/bin/env node
// Local web editor for the project's workflows (.forge/workflows/*.json). Run from the project root:
//   node <forge>/scripts/ui.mjs [--port 4747]
// Listens on 127.0.0.1 only. Writes go through the same validation as workflow.mjs.
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { PLUGIN_ROOT, findProjectRoot } from './lib/config.mjs';
import { CONTEXT_VALUES, INPUT_VALUES, PLACEHOLDERS, STOP_VALUES, WHEN_VALUES, WORKFLOW_NAME, deleteWorkflow, listPresets, listSkills, listWorkflows, resolveFolder, ruleTargetErrors, saveWorkflow, validateWorkflow } from './lib/workflow.mjs';

const portArg = process.argv.indexOf('--port');
const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 4747;
const root = findProjectRoot();
if (!root) {
  process.stderr.write('forge: no .forge/config.json found. Run /forge:init first, then start the editor from the project.\n');
  process.exit(1);
}

const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

const configPath = join(root, '.forge', 'config.json');
const readConfig = () => (existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {});

function workflowsState() {
  const def = readConfig().workflows?.default || null;
  return { default: def, workflows: listWorkflows(root).map(({ name, workflow }) => ({ name, workflow })) };
}

function setDefault(name) {
  const cfg = readConfig();
  cfg.workflows = { ...(cfg.workflows || {}), default: name };
  if (!name) delete cfg.workflows.default;
  writeFileSync(configPath, JSON.stringify(cfg, null, 2) + '\n');
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((ok, ko) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) ko(new Error('body too large'));
    });
    req.on('end', () => {
      try {
        ok(JSON.parse(data || '{}'));
      } catch (err) {
        ko(err);
      }
    });
  });
}

// Folders next to this project where forge is installed, offered when linking one.
function folderSuggestions() {
  try {
    return readdirSync(dirname(root), { withFileTypes: true })
      .filter((d) => d.isDirectory() && join(dirname(root), d.name) !== root && existsSync(join(dirname(root), d.name, '.forge', 'config.json')))
      .map((d) => relative(root, join(dirname(root), d.name)));
  } catch {
    return [];
  }
}

const server = createServer(async (req, res) => {
  if (!allowedHosts.has(req.headers.host)) return send(res, 403, { error: 'forbidden host' });
  try {
    if (req.method === 'GET' && req.url === '/') {
      return send(res, 200, readFileSync(join(PLUGIN_ROOT, 'ui', 'index.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && req.url === '/api/state') {
      return send(res, 200, {
        root,
        ...workflowsState(),
        skills: listSkills(root),
        presets: listPresets(),
        folders: folderSuggestions(),
        enums: { context: CONTEXT_VALUES, stop: STOP_VALUES, when: WHEN_VALUES, placeholders: PLACEHOLDERS, input: INPUT_VALUES },
      });
    }
    if (req.method === 'GET' && req.url.startsWith('/api/skill?')) {
      const name = new URL(req.url, 'http://x').searchParams.get('name');
      const skill = listSkills(root).find((k) => k.name === name);
      if (!skill?.path) return send(res, 404, { error: `skill "${name}" not found on this machine` });
      return send(res, 200, { name, path: skill.path, content: readFileSync(skill.path, 'utf8') });
    }
    if (req.method === 'GET' && req.url.startsWith('/api/dirs?')) {
      const dir = resolveFolder(root, new URL(req.url, 'http://x').searchParams.get('path') || '..');
      try {
        const dirs = readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
          .map((d) => ({ name: d.name, forge: existsSync(join(dir, d.name, '.forge', 'config.json')) }))
          .sort((a, b) => b.forge - a.forge || a.name.localeCompare(b.name));
        return send(res, 200, { path: dir, parent: dirname(dir), forge: existsSync(join(dir, '.forge', 'config.json')), dirs });
      } catch (err) {
        return send(res, 404, { error: `cannot read ${dir}: ${err.code || err.message}` });
      }
    }
    if (req.method === 'POST' && req.headers['x-forge'] !== '1') return send(res, 403, { error: 'missing X-Forge header' });
    if (req.method === 'POST' && req.url === '/api/validate') {
      const { workflow, name } = await readBody(req);
      return send(res, 200, { errors: [...validateWorkflow(workflow), ...ruleTargetErrors(workflow, name, root)] });
    }
    if (req.method === 'POST' && req.url === '/api/save') {
      const { name, previous, workflow } = await readBody(req);
      if (!WORKFLOW_NAME.test(name || '')) return send(res, 400, { errors: ['Workflow file name: lowercase letters, digits and hyphens, starting with a letter'] });
      const existing = listWorkflows(root).map((w) => w.name);
      if (name !== previous && existing.includes(name)) return send(res, 400, { errors: [`A workflow named "${name}" already exists`] });
      const errors = validateWorkflow(workflow);
      if (errors.length) return send(res, 400, { errors });
      const path = saveWorkflow(root, name, workflow);
      if (previous && previous !== name && existing.includes(previous)) {
        deleteWorkflow(root, previous);
        if (readConfig().workflows?.default === previous) setDefault(name);
      }
      if (!readConfig().workflows?.default && listWorkflows(root).length === 1) setDefault(name);
      return send(res, 200, { ok: true, path, ...workflowsState() });
    }
    if (req.method === 'POST' && req.url === '/api/delete') {
      const { name } = await readBody(req);
      deleteWorkflow(root, name);
      if (readConfig().workflows?.default === name) setDefault(null);
      return send(res, 200, { ok: true, ...workflowsState() });
    }
    if (req.method === 'POST' && req.url === '/api/copy') {
      const { folder, name, workflow, overwrite } = await readBody(req);
      const target = resolveFolder(root, String(folder || '').trim());
      if (!String(folder || '').trim() || target === root) return send(res, 400, { error: 'give the folder of another project' });
      if (!existsSync(join(target, '.forge', 'config.json'))) return send(res, 400, { error: `forge is not installed in ${folder}: run forge install there first` });
      if (!WORKFLOW_NAME.test(name || '')) return send(res, 400, { error: 'the name takes lowercase letters, digits and dashes' });
      if (!overwrite && listWorkflows(target).some((w) => w.name === name)) return send(res, 409, { exists: true, error: `${folder} already has a workflow named ${name}` });
      const errors = validateWorkflow(workflow);
      if (errors.length) return send(res, 400, { error: errors.join('; ') });
      // A relative "path" is relative to the project that holds the workflow: keep it pointing at the same place.
      const copy = { ...workflow };
      if (copy.path?.trim()) {
        const home = resolveFolder(root, copy.path.trim());
        if (home === target) delete copy.path;
        else if (!isAbsolute(copy.path.trim()) && !copy.path.trim().startsWith('~')) copy.path = relative(target, home) || '.';
      }
      saveWorkflow(target, name, copy);
      return send(res, 200, { ok: true, warnings: ruleTargetErrors(copy, name, target) });
    }
    if (req.method === 'POST' && req.url === '/api/default') {
      const { name } = await readBody(req);
      if (!listWorkflows(root).some((w) => w.name === name)) return send(res, 400, { error: `no workflow named "${name}"` });
      setDefault(name);
      return send(res, 200, { ok: true, ...workflowsState() });
    }
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    return send(res, 500, { error: err.message });
  }
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`forge workflow editor: http://localhost:${port}  (project ${root})\nCtrl+C to stop.\n`);
});
