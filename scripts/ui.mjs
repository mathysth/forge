#!/usr/bin/env node
// ui.mjs: the local server behind the workflow editor (`forge ui`). It serves ui/index.html and a
// small JSON API the page calls to read and save the project's workflows (.forge/workflows/*.json).
//   node <forge>/scripts/ui.mjs [--port 4747]      (from the project; `forge ui` starts it for you)
//
// It listens on 127.0.0.1 only, answers only requests addressed to localhost, and every write needs
// the X-Forge header (a page from another site cannot send it). Writes go through the same validation
// as workflow.mjs.
//
// API:
//   GET  /api/state              workflows, default, skills, templates, nearby forge projects
//   GET  /api/skill?name=…       the text of a skill, to read it before adding it
//   GET  /api/dirs?path=…        folders, for the "Browse…" picker of a workflow's path
//   POST /api/validate           { workflow, name } → { errors }
//   POST /api/save               { name, previous?, workflow }: create, update or rename
//   POST /api/delete             { name }
//   POST /api/copy               { folder, name, workflow, overwrite? }: install it in another project
//   POST /api/default            { name }: the workflow /forge:run uses when several fit
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { PLUGIN_ROOT, findProjectRoot } from './lib/config.mjs';
import { listSkills } from './lib/skills.mjs';
import { CONTEXT_VALUES, INPUT_VALUES, PLACEHOLDERS, STOP_VALUES, WHEN_VALUES, WORKFLOW_NAME, deleteWorkflow, listPresets, listWorkflows, resolveFolder, ruleTargetErrors, saveWorkflow, validateWorkflow } from './lib/workflow.mjs';

const portArg = process.argv.indexOf('--port');
const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 4747;
const root = findProjectRoot();
if (!root) {
  process.stderr.write('forge: no .forge/config.json found. Run /forge:init first, then start the editor from the project.\n');
  process.exit(1);
}
const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
const configPath = join(root, '.forge', 'config.json');

// ---------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------

const routes = {
  'GET /': () => page(readFileSync(join(PLUGIN_ROOT, 'ui', 'index.html'), 'utf8')),

  'GET /api/state': () => ok({
    root,
    ...workflowsState(),
    skills: listSkills(root),
    presets: listPresets(),
    folders: nearbyForgeProjects(),
    enums: { context: CONTEXT_VALUES, stop: STOP_VALUES, when: WHEN_VALUES, placeholders: PLACEHOLDERS, input: INPUT_VALUES },
  }),

  'GET /api/skill': (query) => {
    const name = query.get('name');
    const skill = listSkills(root).find((s) => s.name === name);
    if (!skill?.path) return reply(404, { error: `skill "${name}" not found on this machine` });
    return ok({ name, path: skill.path, content: readFileSync(skill.path, 'utf8') });
  },

  'GET /api/dirs': (query) => {
    const dir = resolveFolder(root, query.get('path') || '..');
    try {
      const dirs = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
        .map((d) => ({ name: d.name, forge: hasForge(join(dir, d.name)) }))
        .sort((a, b) => b.forge - a.forge || a.name.localeCompare(b.name));
      return ok({ path: dir, parent: dirname(dir), forge: hasForge(dir), dirs });
    } catch (err) {
      return reply(404, { error: `cannot read ${dir}: ${err.code || err.message}` });
    }
  },

  'POST /api/validate': ({ workflow, name }) => ok({ errors: [...validateWorkflow(workflow), ...ruleTargetErrors(workflow, name, root)] }),

  // A new name with a previous one renames: the old file goes, and the default follows.
  'POST /api/save': ({ name, previous, workflow }) => {
    if (!WORKFLOW_NAME.test(name || '')) return reply(400, { errors: ['Workflow file name: lowercase letters, digits and hyphens, starting with a letter'] });
    const existing = listWorkflows(root).map((w) => w.name);
    if (name !== previous && existing.includes(name)) return reply(400, { errors: [`A workflow named "${name}" already exists`] });
    const errors = validateWorkflow(workflow);
    if (errors.length) return reply(400, { errors });

    const path = saveWorkflow(root, name, workflow);
    if (previous && previous !== name && existing.includes(previous)) {
      deleteWorkflow(root, previous);
      if (defaultWorkflow() === previous) setDefault(name);
    }
    if (!defaultWorkflow() && listWorkflows(root).length === 1) setDefault(name);
    return ok({ ok: true, path, ...workflowsState() });
  },

  'POST /api/delete': ({ name }) => {
    deleteWorkflow(root, name);
    if (defaultWorkflow() === name) setDefault(null);
    return ok({ ok: true, ...workflowsState() });
  },

  'POST /api/copy': ({ folder, name, workflow, overwrite }) => {
    const target = resolveFolder(root, String(folder || '').trim());
    if (!String(folder || '').trim() || target === root) return reply(400, { error: 'give the folder of another project' });
    if (!hasForge(target)) return reply(400, { error: `forge is not installed in ${folder}: run forge install there first` });
    if (!WORKFLOW_NAME.test(name || '')) return reply(400, { error: 'the name takes lowercase letters, digits and dashes' });
    if (!overwrite && listWorkflows(target).some((w) => w.name === name)) return reply(409, { exists: true, error: `${folder} already has a workflow named ${name}` });
    const errors = validateWorkflow(workflow);
    if (errors.length) return reply(400, { error: errors.join('; ') });

    const copy = withPathFrom(target, workflow);
    saveWorkflow(target, name, copy);
    return ok({ ok: true, warnings: ruleTargetErrors(copy, name, target) });
  },

  'POST /api/default': ({ name }) => {
    if (!listWorkflows(root).some((w) => w.name === name)) return reply(400, { error: `no workflow named "${name}"` });
    setDefault(name);
    return ok({ ok: true, ...workflowsState() });
  },
};

// A relative "path" is relative to the project that holds the workflow: rewrite it so the copy still
// points at the same repository, and drop it when that repository is the target itself.
function withPathFrom(target, workflow) {
  const copy = { ...workflow };
  const path = copy.path?.trim();
  if (!path) return copy;
  const home = resolveFolder(root, path);
  if (home === target) delete copy.path;
  else if (!isAbsolute(path) && !path.startsWith('~')) copy.path = relative(target, home) || '.';
  return copy;
}

// ---------------------------------------------------------------------------------------------
// Project state
// ---------------------------------------------------------------------------------------------

const readConfig = () => (existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {});
const defaultWorkflow = () => readConfig().workflows?.default;
const hasForge = (dir) => existsSync(join(dir, '.forge', 'config.json'));

function workflowsState() {
  return { default: defaultWorkflow() || null, workflows: listWorkflows(root).map(({ name, workflow }) => ({ name, workflow })) };
}

function setDefault(name) {
  const config = readConfig();
  config.workflows = { ...(config.workflows || {}), default: name };
  if (!name) delete config.workflows.default;
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
}

// Sibling folders where forge is installed, suggested when a workflow works on another repository.
function nearbyForgeProjects() {
  const parent = dirname(root);
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((d) => d.isDirectory() && join(parent, d.name) !== root && hasForge(join(parent, d.name)))
      .map((d) => relative(root, join(parent, d.name)));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------

const reply = (status, body) => ({ status, body, type: 'application/json' });
const ok = (body) => reply(200, body);
const page = (html) => ({ status: 200, body: html, type: 'text/html; charset=utf-8' });

async function handle(req) {
  if (!allowedHosts.has(req.headers.host)) return reply(403, { error: 'forbidden host' });
  const url = new URL(req.url, 'http://localhost');
  const route = routes[`${req.method} ${url.pathname}`];
  if (req.method === 'POST' && req.headers['x-forge'] !== '1') return reply(403, { error: 'missing X-Forge header' });
  if (!route) return reply(404, { error: 'not found' });
  return route(req.method === 'POST' ? await readBody(req) : url.searchParams);
}

function readBody(req) {
  return new Promise((done, failed) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) failed(new Error('body too large'));
    });
    req.on('end', () => {
      try {
        done(JSON.parse(data || '{}'));
      } catch (err) {
        failed(err);
      }
    });
  });
}

const server = createServer(async (req, res) => {
  let answer;
  try {
    answer = await handle(req);
  } catch (err) {
    answer = reply(500, { error: err.message });
  }
  res.writeHead(answer.status, { 'Content-Type': answer.type, 'Cache-Control': 'no-store' });
  res.end(answer.type === 'application/json' ? JSON.stringify(answer.body) : answer.body);
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`forge workflow editor: http://localhost:${port}  (project ${root})\nCtrl+C to stop.\n`);
});
