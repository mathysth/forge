#!/usr/bin/env node
// ui.mjs: the local server behind forge's web app (`forge ui`). It serves the app built in app/dist
// and a small JSON API to read and save the project's workflows (.forge/workflows/*.json).
//   node <forge>/scripts/ui.mjs [--port 4747]      (from the project; `forge ui` starts it for you)
//
// It listens on 127.0.0.1 (on 0.0.0.0 with FORGE_UI_HOST inside Docker, which publishes the port on
// 127.0.0.1 only), answers only requests addressed to localhost, and every write needs the X-Forge
// header (a page from another site cannot send it). Writes go through the same validation as
// workflow.mjs.
//
// API:
//   GET  /api/state              workflows, default, skills, templates, nearby forge projects
//   GET  /api/projects           the projects the app can switch to, and the open one
//   POST /api/project            { path }: open another forge project (and remember it)
//   POST /api/project-forget     { path }: take a project off the list
//   GET  /api/skill?name=…       the text of a skill, to read it before adding it
//   GET  /api/agent?name=…       the text of a subagent, to read what a fresh-context step runs as
//   POST /api/run-archive        { dir, archived }: hide a run from the list, or bring it back
//   POST /api/run-delete         { dir }: delete a run folder (its worktree is left alone)
//   GET  /api/learning           the rules forge learned and what each run left to learn from
//   POST /api/rule               { rule }: write a rule in the rules folder
//   POST /api/rule-edit          { file, text }: replace a rule's markdown
//   POST /api/rule-delete        { file }
//   GET  /api/dirs?path=…        folders, for the "Browse…" picker of a workflow's path
//   POST /api/validate           { workflow, name } → { errors }
//   POST /api/save               { name, previous?, workflow }: create, update or rename
//   POST /api/delete             { name }
//   POST /api/copy               { folder, name, workflow, overwrite? }: install it in another project
//   POST /api/default            { name }: the workflow /forge:run uses when several fit
//   GET  /api/config             the project's settings, forge's defaults filled in
//   POST /api/config             { config }: validate, then write what differs from the defaults
//   GET  /api/host               credential env var names, tracker CLIs and MCP servers on this machine
//   GET  /api/principles         the design principles the project can turn on
//   POST /api/principle          { name, text, create }: write .forge/principles/<name>.md
//   POST /api/principle-delete   { name }: delete the project's file (a shipped one comes back)
//   GET  /api/runs               every run of the project, newest first, with its steps' status
//   GET  /api/run?dir=…          one run: its state and the files it wrote
//   GET  /api/run-file?dir=…&file=…   one text file of a run (report, plan, progress, final report)
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, normalize, relative } from 'node:path';
import { PLUGIN_ROOT, RUNTIME_KINDS, TRACKER_VIA, configErrors, defaultConfig, findProjectRoot, loadConfig, withoutDefaults } from './lib/config.mjs';
import { listAgents, listSkills } from './lib/skills.mjs';
import { deleteRule, editRule, history, writeRule } from './lib/learn.mjs';
import { CONTEXT_VALUES, EFFORT_VALUES, INPUT_VALUES, MODEL_ALIASES, MODEL_PROVIDERS, PLACEHOLDERS, STOP_VALUES, WHEN_VALUES, WORKFLOW_NAME, deleteWorkflow, listPresets, listWorkflows, resolveFolder, ruleTargetErrors, saveWorkflow, validateWorkflow } from './lib/workflow.mjs';

const portArg = process.argv.indexOf('--port');
const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 4747;
// The project shown is the one forge ui was started from, else the last one opened in the app. The
// app can switch to any project of the list (~/.config/forge/projects.json), which every start fills.
const projectsFile = join(homedir(), '.config', 'forge', 'projects.json');
let root = findProjectRoot() || readProjects().current;
if (!root || !hasForge(root)) {
  process.stderr.write('forge: no .forge/config.json found here and no project opened before. Run /forge:init in a project first.\n');
  process.exit(1);
}
const host = process.env.FORGE_UI_HOST || '127.0.0.1';
const appDir = join(PLUGIN_ROOT, '..', 'app', 'dist');
const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
let configPath = join(root, '.forge', 'config.json');
openProject(root);

// ---------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------

const routes = {
  'GET /api/state': () => ok({
    root,
    ...workflowsState(),
    skills: listSkills(root),
    presets: listPresets(),
    folders: nearbyForgeProjects(),
    models: MODEL_PROVIDERS,
    enums: { context: CONTEXT_VALUES, stop: STOP_VALUES, when: WHEN_VALUES, placeholders: PLACEHOLDERS, input: INPUT_VALUES, model: MODEL_ALIASES, effort: EFFORT_VALUES },
  }),

  'GET /api/projects': () => ok(projectsState()),

  'POST /api/project': ({ path }) => {
    const target = String(path || '').trim();
    if (!isAbsolute(target) || !hasForge(target)) return reply(400, { error: `forge is not installed in ${target || 'this folder'}: run /forge:init there first` });
    openProject(normalize(target));
    return ok(projectsState());
  },

  'POST /api/project-forget': ({ path }) => {
    if (path === root) return reply(400, { error: 'this project is open: switch to another one first' });
    writeProjects({ ...readProjects(), projects: readProjects().projects.filter((p) => p !== path) });
    return ok(projectsState());
  },

  'GET /api/skill': (query) => {
    const name = query.get('name');
    const skill = listSkills(root).find((s) => s.name === name);
    if (!skill?.path) return reply(404, { error: `skill "${name}" not found on this machine` });
    return ok({ name, path: skill.path, content: readFileSync(skill.path, 'utf8') });
  },

  'GET /api/agent': (query) => {
    const name = query.get('name');
    const agent = listAgents(root).find((a) => a.name === name);
    if (!agent) return reply(404, { error: `agent "${name}" not found on this machine` });
    return ok({ name, path: agent.path, content: readFileSync(agent.path, 'utf8') });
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
    if (!listWorkflows(root).some((w) => w.name === name)) return reply(404, { error: `no workflow named "${name}"` });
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

  'GET /api/config': () => ok({ config: loadConfig(root), options: { via: TRACKER_VIA, runtime: RUNTIME_KINDS }, defaults: defaultConfig() }),

  'POST /api/config': ({ config }) => {
    const errors = configErrors(config);
    if (errors.length) return reply(400, { errors });
    writeFileSync(configPath, JSON.stringify(withoutDefaults(config, defaultConfig(), readConfig()), null, 2) + '\n');
    return ok({ ok: true, config: loadConfig(root) });
  },

  'GET /api/host': () => ok(hostInfo()),

  'GET /api/principles': () => ok({ principles: listPrinciples() }),

  'POST /api/principle': ({ name, text, create }) => {
    if (!PRINCIPLE_NAME.test(name || '')) return reply(400, { error: 'the name must be lowercase words joined by dashes' });
    if (!/^title:\s*\S/m.test(text || '')) return reply(400, { error: 'a principle needs a title' });
    if (create && listPrinciples().some((p) => p.name === name)) return reply(400, { error: `a principle named "${name}" already exists` });
    mkdirSync(projectPrinciples(), { recursive: true });
    writeFileSync(join(projectPrinciples(), `${name}.md`), text.endsWith('\n') ? text : `${text}\n`);
    return ok({ principles: listPrinciples() });
  },

  'POST /api/principle-delete': ({ name }) => {
    const file = PRINCIPLE_NAME.test(name || '') && join(projectPrinciples(), `${name}.md`);
    if (!file || !existsSync(file)) return reply(404, { error: 'no such principle in this project' });
    rmSync(file);
    return ok({ principles: listPrinciples() });
  },

  'GET /api/runs': () => ok({ runs: listRuns() }),

  'GET /api/run': (query) => {
    const dir = runDir(query.get('dir'));
    if (!dir) return reply(404, { error: 'no such run' });
    return ok({ run: summarize(dir), state: JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')), files: runFiles(dir), contract: readJsonIn(dir, 'contract.json') });
  },

  'GET /api/run-file': (query) => {
    const dir = runDir(query.get('dir'));
    const file = dir && join(dir, normalize(query.get('file') || ''));
    if (!file || !file.startsWith(dir + '/') || !/\.(md|json|txt|log)$/.test(file) || !existsSync(file)) return reply(404, { error: 'no such file' });
    return ok({ content: readFileSync(file, 'utf8') });
  },

  'POST /api/run-archive': ({ dir: rel, archived }) => {
    const dir = runDir(rel);
    if (!dir) return reply(404, { error: 'no such run' });
    if (archived) writeFileSync(join(dir, ARCHIVED), `${new Date().toISOString()}\n`);
    else rmSync(join(dir, ARCHIVED), { force: true });
    return ok({ run: summarize(dir) });
  },

  'POST /api/run-delete': ({ dir: rel }) => {
    const dir = runDir(rel);
    if (!dir) return reply(404, { error: 'no such run' });
    rmSync(dir, { recursive: true, force: true });
    const ticket = dirname(dir);
    if (ticket !== runsRoot() && !readdirSync(ticket).length) rmSync(ticket, { recursive: true, force: true });
    return ok({ ok: true });
  },

  'GET /api/learning': () => ok(history(root)),

  'POST /api/rule': ({ rule }) => {
    try {
      return ok({ file: writeRule(root, rule || {}), ...history(root) });
    } catch (err) {
      return reply(400, { error: err.message });
    }
  },

  'POST /api/rule-edit': ({ file, text }) => {
    try {
      editRule(root, file, text);
      return ok(history(root));
    } catch (err) {
      return reply(400, { error: err.message });
    }
  },

  'POST /api/rule-delete': ({ file }) => {
    try {
      deleteRule(root, file);
      return ok(history(root));
    } catch (err) {
      return reply(400, { error: err.message });
    }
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
function hasForge(dir) {
  return existsSync(join(dir, '.forge', 'config.json'));
}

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
function readProjects() {
  const saved = readJsonFile(projectsFile) || {};
  return { current: saved.current || null, projects: Array.isArray(saved.projects) ? saved.projects : [] };
}

function writeProjects(value) {
  mkdirSync(dirname(projectsFile), { recursive: true });
  writeFileSync(projectsFile, JSON.stringify(value, null, 2) + '\n');
}

function openProject(path) {
  root = path;
  configPath = join(root, '.forge', 'config.json');
  const { projects } = readProjects();
  writeProjects({ current: root, projects: projects.includes(root) ? projects : [...projects, root] });
}

// The saved projects plus the forge projects next to the open one, so a sibling repository shows up
// before it was ever opened.
function projectsState() {
  const nearby = nearbyForgeProjects().map((p) => join(root, p));
  const paths = [...new Set([...readProjects().projects, ...nearby])];
  return {
    current: root,
    projects: paths.map((path) => ({ path, name: path.split('/').pop(), saved: readProjects().projects.includes(path), found: hasForge(path) })),
  };
}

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
// Runs: read only, from .forge/runs/<ticket>/<workflow>/state.json, written by run.mjs
// ---------------------------------------------------------------------------------------------

// A run the user archived keeps its files (forge still learns from it) but leaves the list.
const ARCHIVED = '.archived';
const runsRoot = () => join(root, loadConfig(root).paths?.runs || '.forge/runs');
const readJsonIn = (dir, name) => {
  try {
    return JSON.parse(readFileSync(join(dir, name), 'utf8'));
  } catch {
    return null;
  }
};

// The folder of a run given as "<ticket>/<workflow>", only if it is one.
function runDir(rel) {
  if (!rel) return null;
  const base = runsRoot();
  const dir = join(base, normalize(rel));
  return dir.startsWith(base + '/') && existsSync(join(dir, 'state.json')) ? dir : null;
}

// What the user's machine offers to reach trackers: names of the env vars that look like credentials
// (never their values), the tracker CLIs, and the MCP servers configured in Claude Code. In Docker,
// forge ui measures the first two on the host and passes them in FORGE_HOST_ENV and FORGE_HOST_CLI.
function hostInfo() {
  const env = process.env.FORGE_HOST_ENV !== undefined
    ? process.env.FORGE_HOST_ENV.split(',').filter(Boolean)
    : Object.keys(process.env).filter((k) => /TOKEN|KEY|EMAIL/.test(k));
  const cli = process.env.FORGE_HOST_CLI !== undefined
    ? process.env.FORGE_HOST_CLI.split(',').filter(Boolean)
    : ['glab', 'gh'].filter((bin) => {
        try {
          execFileSync('sh', ['-c', `command -v ${bin}`], { stdio: 'ignore' });
          return true;
        } catch {
          return false;
        }
      });
  return { env, cli, mcp: mcpServers(), agents: listAgents(root) };
}

function mcpServers() {
  const servers = [];
  const add = (obj, scope) => Object.keys(obj?.mcpServers || {}).forEach((name) => servers.push({ name, scope }));
  const user = readJsonFile(join(homedir(), '.claude.json'));
  add(user, 'user');
  add(user?.projects?.[root], 'local');
  add(readJsonFile(join(root, '.mcp.json')), 'project');
  return servers;
}

function readJsonFile(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const firstSentence = (text) => text.split(/\n\s*\n/)[0].replace(/[*`_]/g, '').replace(/\s+/g, ' ').match(/^.*?[.!?](?=\s|$)/)?.[0] || text.slice(0, 160);

// Shipped principles and the project's own (.forge/principles/, which win on the same name).
const PRINCIPLE_NAME = /^[a-z][a-z0-9-]{1,60}$/;
const projectPrinciples = () => join(root, '.forge', 'principles');

function listPrinciples() {
  const found = new Map();
  for (const [dir, origin] of [[join(PLUGIN_ROOT, 'principles'), 'forge'], [projectPrinciples(), 'project']]) {
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const name = file.slice(0, -3);
      const text = readFileSync(join(dir, file), 'utf8');
      const body = text.replace(/^---[\s\S]*?---/, '').replace(/^#.*$/m, '').trim();
      found.set(name, { name, origin, overrides: origin === 'project' && found.has(name), title: text.match(/^title:\s*(.+)$/m)?.[1] || name, summary: firstSentence(text.match(/^summary:\s*(.+)$/m)?.[1] || body), text });
    }
  }
  return [...found.values()];
}

function listRuns() {
  const base = runsRoot();
  if (!existsSync(base)) return [];
  const runs = [];
  for (const ticket of readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const wf of readdirSync(join(base, ticket.name), { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const dir = join(base, ticket.name, wf.name);
      if (existsSync(join(dir, 'state.json'))) runs.push(summarize(dir));
    }
  }
  return runs.filter(Boolean).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

function summarize(dir) {
  const state = readJsonIn(dir, 'state.json');
  if (!state) return null;
  const steps = (state.steps || []).map((s) => ({ id: s.id, skill: s.skill, status: s.status, verdict: s.verdict, runs: s.runs, verdict_required: s.verdict_required, model: s.model, effort: s.effort }));
  const finished = steps.every((s) => s.status !== 'pending');
  const failed = steps.some((s) => s.verdict === 'fail' || s.verdict === 'blocked');
  return {
    dir: relative(runsRoot(), dir),
    ticket_ref: state.ticket_ref,
    ticket_id: state.ticket_id,
    title: readJsonIn(dir, 'ticket.json')?.title || null,
    workflow: state.workflow_id,
    base: state.base,
    created_at: state.created_at,
    updated_at: statSync(join(dir, 'state.json')).mtime.toISOString(),
    status: state.switched_to ? 'switched' : state.awaiting ? 'waiting' : finished ? (failed ? 'finished-with-issues' : 'finished') : 'in-progress',
    awaiting: state.awaiting || null,
    worktree: state.worktree?.path || null,
    archived: existsSync(join(dir, ARCHIVED)),
    steps,
  };
}

function runFiles(dir) {
  const files = [];
  const walk = (sub) => {
    for (const entry of readdirSync(join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(md|json|txt|log)$/.test(entry.name) && entry.name !== 'state.json') files.push(rel);
    }
  };
  walk('');
  return files.sort();
}

// ---------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------

const reply = (status, body) => ({ status, body, type: 'application/json' });
const ok = (body) => reply(200, body);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };

// A file of the built app, or its index.html for the app's own routes (/workflows, /skills…).
function appFile(pathname) {
  if (!existsSync(join(appDir, 'index.html'))) return { status: 503, body: `The app is not built: run "npm ci && npm run build" in ${join(PLUGIN_ROOT, '..', 'app')}, or start it with "forge ui" (Docker).\n`, type: 'text/plain; charset=utf-8' };
  const file = join(appDir, normalize(decodeURIComponent(pathname)));
  const found = file.startsWith(appDir + '/') && extname(file) && existsSync(file) ? file : join(appDir, 'index.html');
  return { status: 200, body: readFileSync(found), type: TYPES[extname(found)] || 'application/octet-stream' };
}

async function handle(req) {
  if (!allowedHosts.has(req.headers.host)) return reply(403, { error: 'forbidden host' });
  const url = new URL(req.url, 'http://localhost');
  const route = routes[`${req.method} ${url.pathname}`];
  if (req.method === 'POST' && req.headers['x-forge'] !== '1') return reply(403, { error: 'missing X-Forge header' });
  const pageRoot = req.headers['x-forge-root'] && decodeURIComponent(req.headers['x-forge-root']);
  if (req.method === 'POST' && pageRoot && pageRoot !== root && url.pathname !== '/api/project') return reply(409, { error: `another tab opened ${root}: reload this page` });
  if (!route && req.method === 'GET' && !url.pathname.startsWith('/api/')) return appFile(url.pathname);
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

server.listen(port, host, () => {
  process.stdout.write(`forge workflow editor: http://localhost:${port}  (project ${root})\nCtrl+C to stop.\n`);
});
