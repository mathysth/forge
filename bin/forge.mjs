#!/usr/bin/env node
// forge CLI
//   forge install [--yes]   set up forge in the current project (--yes: detected defaults, no questions)
//   forge ui [--port N]     open the workflow editor
//   forge check             validate .forge/config.json and the project's workflows
//   forge doctor            show which tools forge can use here
//   forge add <file|url>    install a workflow someone shared with you
//   forge update            update the Claude Code plugin and the forge command
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = join(PLUGIN_ROOT, 'scripts');
const argv = process.argv.slice(2);
const YES = argv.includes('--yes') || argv.includes('-y');

const c = {
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
};

// ---------- helpers ----------
function run(bin, args, opts = {}) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
  } catch {
    return null;
  }
}
const has = (bin) => run('sh', ['-c', `command -v ${bin}`]) !== null;
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};

function gitRoot() {
  return run('git', ['rev-parse', '--show-toplevel']);
}

function detect(root) {
  const pkg = readJson(join(root, 'package.json')) || {};
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const composer = readJson(join(root, 'composer.json')) || {};
  const composerDeps = { ...(composer.require || {}), ...(composer['require-dev'] || {}) };
  const remote = run('git', ['remote', 'get-url', 'origin'], { cwd: root }) || '';
  const head = run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: root });
  const branches = run('git', ['branch', '-a', '--format=%(refname:short)'], { cwd: root }) || '';
  const base = head ? head.replace(/^origin\//, '') : ['develop', 'main', 'master'].find((b) => branches.split('\n').some((x) => x.replace(/^origin\//, '') === b)) || 'main';

  let tracker = 'file';
  if (/gitlab/i.test(remote)) tracker = 'gitlab';
  else if (/github\.com/i.test(remote)) tracker = 'github';

  let url = '';
  if (existsSync(join(root, 'angular.json'))) url = 'http://localhost:4200';
  else if (deps.vite) url = 'http://localhost:5173';
  else if (deps.next || deps['react-scripts']) url = 'http://localhost:3000';
  else if (deps.nuxt) url = 'http://localhost:3000';

  const onEdit = [];
  const verify = [];
  if (deps.eslint) onEdit.push({ match: '\\.(ts|tsx|js|jsx|mjs|vue)$', run: 'npx eslint {file}', timeout: 60 });
  if (deps.prettier) onEdit.push({ match: '\\.(ts|tsx|js|jsx|vue|css|scss|html|json)$', run: 'npx prettier --check {file}', timeout: 30 });
  if (composerDeps['friendsofphp/php-cs-fixer']) onEdit.push({ match: '\\.php$', run: 'vendor/bin/php-cs-fixer fix --dry-run --diff {file}', timeout: 60 });
  const tsconfig = ['tsconfig.app.json', 'tsconfig.json'].find((f) => existsSync(join(root, f)));
  if (tsconfig && deps.typescript) verify.push({ name: 'typecheck', run: `npx tsc --noEmit -p ${tsconfig}` });
  if (deps['vue-tsc']) verify.push({ name: 'vue-typecheck', run: 'npx vue-tsc --noEmit' });
  if (composerDeps['phpstan/phpstan']) verify.push({ name: 'phpstan', run: 'vendor/bin/phpstan analyse --no-progress' });

  // Untracked files a fresh worktree needs. The install command is the user's: there is no way to guess it.
  const envFiles = ['.env', '.env.local', '.env.development.local', '.env.test.local'].filter((f) => existsSync(join(root, f)));

  const repoPath = remote.replace(/\.git$/, '').replace(/^.*?[:/]([^/:]+\/.+)$/, '$1').replace(/^\/+/, '');
  return { tracker, remote, repoPath, base, url, onEdit, verify, envFiles };
}

function addIgnore(file, lines) {
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const missing = lines.filter((l) => !current.split('\n').includes(l));
  if (!missing.length) return [];
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${current && !current.endsWith('\n') ? '\n' : ''}# forge\n${missing.join('\n')}\n`);
  return missing;
}

function pluginInstalled() {
  const out = run('claude', ['plugin', 'list', '--json']);
  if (!out) return null;
  try {
    const list = JSON.parse(out);
    const arr = Array.isArray(list) ? list : list.plugins || [];
    return arr.some((p) => String(p.id || p.name || '').startsWith('forge@') || p.name === 'forge');
  } catch {
    return /forge@forge/.test(out);
  }
}

function openBrowser(url) {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  if (!has(opener)) return false;
  spawn(opener, [url], { stdio: 'ignore', detached: true }).unref();
  return true;
}

function startEditor(root, port = 4747) {
  const url = `http://localhost:${port}`;
  console.log(`\n${c.bold('Workflow editor')} → ${url}  ${c.dim('(Ctrl+C to stop)')}`);
  const child = spawn(process.execPath, [join(SCRIPTS, 'ui.mjs'), '--port', String(port)], { cwd: root, stdio: 'inherit' });
  setTimeout(() => openBrowser(url) || console.log(`Open ${url} in your browser.`), 600);
  return new Promise((ok) => child.on('exit', ok));
}

// ---------- install ----------
let p;
const MARKETPLACE = existsSync(join(PLUGIN_ROOT, '.git')) ? PLUGIN_ROOT : 'mathysth/forge';
const TRACKERS = { gitlab: 'GitLab', github: 'GitHub', linear: 'Linear', jira: 'Jira', file: 'Markdown files' };
const CLI = { gitlab: 'glab', github: 'gh' };

function stopIfCancelled(value) {
  if (p.isCancel(value)) {
    p.cancel('Cancelled. Nothing more was changed.');
    process.exit(1);
  }
  return value;
}
const select = async (o) => stopIfCancelled(await p.select(o));
const multiselect = async (o) => stopIfCancelled(await p.multiselect({ required: false, ...o }));
const text = async (o) => stopIfCancelled(await p.text(o));
const confirm = async (o) => stopIfCancelled(await p.confirm(o));

function defaultVia(name) {
  if (CLI[name]) return has(CLI[name]) ? 'cli' : 'mcp';
  return name === 'jira' ? 'api' : 'mcp';
}

function defaultPlan(d) {
  const lang = (process.env.LANG || '').slice(0, 2).toLowerCase();
  return {
    source: d.tracker,
    trackers: d.tracker === 'file' ? [] : [{ name: d.tracker, via: defaultVia(d.tracker) }],
    base: d.base,
    pattern: 'tracker',
    lang: /^[a-z]{2}$/.test(lang) ? lang : 'en',
    runtime: d.url ? { kind: 'browser', url: d.url, browser: 'claude-in-chrome', start_hint: 'npm start' } : { kind: 'none' },
    onEdit: d.onEdit,
    verify: d.verify,
    principles: ['solid'],
    guard: true,
    storage: 'local',
    worktree: { enabled: false, copy: d.envFiles, setup: '' },
  };
}

const toolName = (cmd) => cmd.replace(/^(npx|vendor\/bin\/)\s*/, '').replace(/^vendor\/bin\//, '').split(' ')[0];

function describe(plan) {
  const via = (t) => {
    if (t.via === 'cli') return `${CLI[t.name]}${has(CLI[t.name]) ? '' : c.yellow(' (not installed)')}`;
    if (t.via === 'mcp') return `MCP server "${t.mcp_server || t.name}"`;
    return 'API key';
  };
  const rt = plan.runtime;
  const rows = [
    ['Tickets', plan.source === 'file' ? 'Markdown files in .forge/tickets/' : plan.trackers.map((t) => `${TRACKERS[t.name]} via ${via(t)}`).join(' + ')],
    ['Branches', `from ${plan.base}, ${plan.pattern === 'tracker' ? 'named like the ticket (1794-title)' : `named ${plan.pattern}`}`],
    ['Language', `reports in ${plan.lang}`],
    ['App tests', rt.kind === 'browser' ? `${rt.url} in ${rt.browser === 'playwright' ? 'Playwright' : 'your Chrome'}`
      : rt.kind === 'api' ? `HTTP API at ${rt.url}` : rt.kind === 'cli' ? 'command-line tool' : 'none'],
    ['Checks', [...plan.onEdit.map((k) => `${toolName(k.run)} after each edit`), ...plan.verify.map((k) => `${k.name} before review`)].join(', ') || 'none detected'],
    ['Principles', plan.principles.length ? plan.principles.map((x) => x.toUpperCase()).join(', ') : 'none'],
    ['Guardrails', plan.guard ? "agents can't push, reset --hard, rebase…" : 'off'],
    ['Worktrees', plan.worktree.enabled ? `one per ticket in .forge/worktrees/${plan.worktree.setup ? `, then ${plan.worktree.setup}` : ''}` : 'off, tickets are worked on in this checkout'],
    ['forge files', plan.storage === 'local' ? '.forge/ stays on your machine (git exclude)' : '.forge/ committed, runs ignored'],
    ['Code map', has('graphify') ? 'Graphify, built locally' : 'skipped (Graphify not installed)'],
  ];
  return rows.map(([k, v]) => `${c.dim(k.padEnd(12))}${v}`).join('\n');
}

async function askTracker(name) {
  const t = { name };
  t.via = await select({
    message: `How do agents reach ${TRACKERS[name]}?`,
    initialValue: defaultVia(name),
    options: [
      ...(CLI[name] ? [{ value: 'cli', label: `${CLI[name]} CLI`, hint: has(CLI[name]) ? 'installed' : 'not installed' }] : []),
      ...(name === 'linear' ? [{ value: 'api', label: 'API key', hint: 'LINEAR_API_KEY' }] : []),
      ...(name === 'jira' ? [{ value: 'api', label: 'API token', hint: 'JIRA_EMAIL + JIRA_API_TOKEN' }] : []),
      { value: 'mcp', label: 'MCP server', hint: 'connected in Claude Code (/mcp) or a claude.ai connector' },
    ],
  });
  if (t.via === 'mcp') t.mcp_server = await text({ message: 'MCP server name, as shown in /mcp', initialValue: name });
  if (name === 'jira') t.base_url = await text({ message: 'Jira URL', placeholder: 'https://your-team.atlassian.net' });
  if (name === 'linear') t.team = await text({ message: 'Linear team key (optional)', placeholder: 'ENG' });
  return t;
}

// Asked on every interactive install, even when the detected setup is kept.
async function askWorktree(plan) {
  plan.worktree.enabled = await confirm({
    message: 'Work on each ticket in its own git worktree (.forge/worktrees/<ticket>), so this checkout is never touched?',
    initialValue: plan.worktree.enabled,
  });
  if (!plan.worktree.enabled) return;
  plan.worktree.setup = (await text({ message: 'Command to run in each new worktree, e.g. to install dependencies (empty: none)', initialValue: plan.worktree.setup, placeholder: 'composer install' })) || '';
  const copy = await text({ message: 'Untracked files to copy into each worktree, comma-separated (empty: none)', initialValue: plan.worktree.copy.join(', '), placeholder: '.env' });
  plan.worktree.copy = String(copy || '').split(',').map((f) => f.trim()).filter(Boolean);
}

async function customize(plan, d) {
  plan.source = await select({
    message: 'Where are the tickets?',
    initialValue: plan.source,
    options: Object.entries(TRACKERS).map(([value, label]) => ({ value, label, hint: value === d.tracker ? 'detected' : undefined })),
  });
  plan.trackers = [];
  if (plan.source !== 'file') {
    plan.trackers.push(await askTracker(plan.source));
    const others = await multiselect({
      message: 'Some tickets also come from another tool? (Space to pick, Enter to skip)',
      options: Object.keys(CLI).concat('linear', 'jira').filter((n) => n !== plan.source).map((value) => ({ value, label: TRACKERS[value] })),
    });
    for (const o of others) plan.trackers.push(await askTracker(o));
  }
  plan.base = await text({ message: 'Default base branch (a ticket can override it: /forge:run 1794 --base release/2.3)', initialValue: plan.base });
  const naming = await select({
    message: 'Branch names',
    initialValue: plan.pattern === 'tracker' ? 'tracker' : 'custom',
    options: [
      { value: 'tracker', label: 'Like the ticket suggests', hint: '1794-title, or Linear\'s branch name' },
      { value: 'custom', label: 'My own pattern' },
    ],
  });
  plan.pattern = naming === 'tracker' ? 'tracker' : await text({ message: 'Pattern ({id} = ticket number, {slug} = title)', initialValue: '{id}-{slug}' });
  const lang = await select({ message: 'Language of reports', initialValue: ['en', 'fr'].includes(plan.lang) ? plan.lang : 'other', options: [{ value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'other', label: 'Other' }] });
  plan.lang = lang === 'other' ? await text({ message: 'Language code', placeholder: 'de, es…' }) : lang;
  const kind = await select({
    message: 'Can a step test the change in the running app, like you would by hand?',
    initialValue: plan.runtime.kind,
    options: [
      { value: 'browser', label: 'Yes, a web app in the browser', hint: d.url ? `detected ${d.url}` : undefined },
      { value: 'api', label: 'Yes, an HTTP API' },
      { value: 'cli', label: 'Yes, a command-line tool' },
      { value: 'none', label: 'No' },
    ],
  });
  plan.runtime = { kind };
  if (kind === 'browser' || kind === 'api') plan.runtime.url = await text({ message: 'Local URL', initialValue: d.url || 'http://localhost:3000' });
  if (kind === 'browser') {
    plan.runtime.browser = await select({
      message: 'Which browser?',
      options: [
        { value: 'claude-in-chrome', label: 'My Chrome (Claude in Chrome)', hint: 'uses your open session' },
        { value: 'playwright', label: 'Playwright', hint: 'separate headless browser' },
      ],
    });
  }
  if (kind !== 'none') plan.runtime.start_hint = await text({ message: 'Command that starts it (shown when it is down)', initialValue: 'npm start' });
  const all = [...d.onEdit.map((k) => ({ ...k, when: 'edit' })), ...d.verify.map((k) => ({ ...k, when: 'verify' }))];
  if (all.length) {
    const picked = await multiselect({
      message: 'Checks to run (Space to toggle)',
      initialValues: all.map((k) => k.run),
      options: all.map((k) => ({ value: k.run, label: k.run, hint: k.when === 'edit' ? 'after each edit' : 'before review' })),
    });
    plan.onEdit = d.onEdit.filter((k) => picked.includes(k.run));
    plan.verify = d.verify.filter((k) => picked.includes(k.run));
  }
  plan.principles = (await confirm({ message: 'Agents apply and check SOLID on the code they write?', initialValue: plan.principles.length > 0 })) ? ['solid'] : [];
  plan.guard = await confirm({ message: 'Block risky git commands for agents (push, reset --hard, rebase…)?', initialValue: plan.guard });
  plan.storage = await select({
    message: 'forge files (.forge/)',
    initialValue: plan.storage,
    options: [
      { value: 'local', label: 'Keep them on my machine', hint: 'git exclude, team .gitignore untouched' },
      { value: 'shared', label: 'Commit them for the team', hint: 'runs and code map ignored' },
    ],
  });
}

function writeSetup(root, plan) {
  const defaults = readJson(join(PLUGIN_ROOT, 'templates', 'config.json'));
  const tickets = { source: plan.source };
  for (const t of plan.trackers) {
    const entry = { via: t.via };
    for (const k of ['mcp_server', 'repo', 'team', 'base_url']) if (t[k]) entry[k] = t[k];
    if (t.name === 'linear' && t.via === 'api') entry.api_key_env = 'LINEAR_API_KEY';
    if (t.name === 'jira' && t.via === 'api') Object.assign(entry, { email_env: 'JIRA_EMAIL', token_env: 'JIRA_API_TOKEN' });
    tickets[t.name] = entry;
  }
  const config = {
    version: 1,
    project: { name: basename(root), report_language: plan.lang },
    tickets,
    branch: { base: plan.base, pattern: plan.pattern },
    worktree: { enabled: plan.worktree.enabled, dir: '.forge/worktrees', copy: plan.worktree.copy, setup: plan.worktree.setup },
    checks: { on_edit: plan.onEdit, verify: plan.verify },
    principles: plan.principles,
    runtime: plan.runtime,
    git: { blocked: plan.guard ? defaults.git.blocked : [] },
  };
  for (const dir of ['rules', 'features', 'calibration', 'principles']) mkdirSync(join(root, '.forge', dir), { recursive: true });
  writeFileSync(join(root, '.forge', 'config.json'), JSON.stringify(config, null, 2) + '\n');
  if (plan.storage === 'local') {
    const exclude = resolve(root, run('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: root }) || '.git/info/exclude');
    addIgnore(exclude, ['.forge/', 'graphify-out/']);
    return 'Wrote .forge/config.json (kept out of git via .git/info/exclude)';
  }
  addIgnore(join(root, '.gitignore'), ['.forge/runs/', '.forge/worktrees/', 'graphify-out/']);
  return 'Wrote .forge/config.json (.forge/runs/, .forge/worktrees/ and graphify-out/ added to .gitignore)';
}

// Runs a command without blocking, so the spinner keeps moving, and shows the elapsed time and the
// command's last output line: a long step must not look like a crash.
function runWithSpinner(s, label, bin, args, opts = {}) {
  return new Promise((done) => {
    const started = Date.now();
    let out = '', last = '';
    const show = () => {
      const secs = Math.round((Date.now() - started) / 1000);
      s.message(`${label} ${c.dim(`${secs}s${last ? ` · ${last.slice(0, 60)}` : ''}`)}`);
    };
    const timer = setInterval(show, 1000);
    const child = spawn(bin, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (d) => {
      out += d;
      const line = String(d).split(/\r?\n|\r/).map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(Boolean).pop();
      if (line) { last = line; show(); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => { clearInterval(timer); done({ status: 1, output: err.message }); });
    child.on('close', (status) => { clearInterval(timer); done({ status, output: out }); });
  });
}

async function installPlugin(plugin) {
  if (!has('claude')) return p.log.warn(`Claude Code CLI not found. Later, in Claude Code: /plugin marketplace add ${MARKETPLACE}, then /plugin install forge@forge`);
  if (plugin) return p.log.success('forge plugin already in Claude Code');
  if (YES) return p.log.warn(`forge plugin not installed (skipped with --yes): claude plugin marketplace add ${MARKETPLACE} && claude plugin install forge@forge`);
  if (!(await confirm({ message: 'Add the forge plugin to Claude Code (all your projects)?', initialValue: true }))) return;
  const s = p.spinner();
  s.start('Installing the forge plugin');
  const add = await runWithSpinner(s, 'Installing the forge plugin', 'claude', ['plugin', 'marketplace', 'add', MARKETPLACE]);
  const inst = add.status === 0 ? await runWithSpinner(s, 'Installing the forge plugin', 'claude', ['plugin', 'install', 'forge@forge', '--scope', 'user']) : add;
  if (inst.status === 0) s.stop('forge plugin installed (restart open Claude Code sessions)');
  else s.error(`Plugin install failed: ${inst.output.trim().split('\n').slice(-3).join(' ')}`);
}

async function buildMap(root) {
  if (!has('graphify')) return p.log.info(`Optional code map: ${c.dim('uv tool install graphifyy')}, then rerun forge install`);
  if (existsSync(join(root, 'graphify-out', 'graph.json'))) return p.log.success('Code map already built (graphify-out/)');
  if (!YES && !(await confirm({ message: 'Build the code map with Graphify now? (local, nothing leaves your machine)', initialValue: true }))) return;
  const s = p.spinner();
  p.log.info(c.dim('This can take a few minutes on a large repository.'));
  s.start('Mapping the code with Graphify');
  const r = await runWithSpinner(s, 'Mapping the code with Graphify', 'graphify', ['extract', '.', '--code-only'], { cwd: root });
  if (r.status === 0) s.stop('Code map built (graphify-out/)');
  else s.error(`Graphify failed: ${r.output.trim().split('\n').slice(-2).join(' ')}`);
}

async function chooseWorkflow(root) {
  const listed = JSON.parse(run(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'list'], { cwd: root }) || '[]');
  const exists = listed.length > 0;
  if (YES) return exists ? false : (p.log.info('No workflow yet: run forge ui, or /forge:workflow in Claude Code'), false);
  const how = await select({
    message: exists ? `Workflows: ${listed.map((w) => w.name).join(', ')}. Edit or add one now?` : 'Last step: your workflow (forge imposes none)',
    initialValue: exists ? 'later' : 'web',
    options: [
      { value: 'web', label: 'Build it in the web editor', hint: 'opens your browser' },
      { value: 'preset', label: 'Start from a template', hint: 'adjust later' },
      { value: 'later', label: exists ? 'No' : 'Later', hint: 'forge ui, or /forge:workflow in Claude Code' },
    ],
  });
  if (how !== 'preset') return how === 'web';
  const presets = JSON.parse(run(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'presets'], { cwd: root }) || '[]');
  const id = await select({ message: 'Template', options: presets.map((t) => ({ value: t.id, label: t.name, hint: t.steps.join(' → ') })) });
  const name = await text({ message: 'Name of this workflow', initialValue: exists ? id : 'dev', validate: (v) => (/^[a-z][a-z0-9-]{0,39}$/.test(v || '') ? undefined : 'lowercase letters, digits, hyphens') });
  const r = spawnSync(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'save', name, join(PLUGIN_ROOT, 'templates', 'workflows', `${id}.json`)], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) {
    p.log.error(`Could not save the template: ${r.stderr.trim()}`);
    return false;
  }
  p.log.success(`Saved .forge/workflows/${name}.json`);
  return confirm({ message: 'Open the web editor to adjust it?', initialValue: false });
}

async function install() {
  p = await import('@clack/prompts');
  const root = gitRoot();
  if (!root) {
    console.log(c.red('Run forge install inside a git repository.'));
    process.exit(1);
  }
  p.intro(`${c.bold('forge')} ${c.dim(root)}`);
  const s = p.spinner();
  s.start('Looking at your project');
  const d = detect(root);
  const plugin = has('claude') ? pluginInstalled() : null;
  s.stop('Project analysed');

  const configured = existsSync(join(root, '.forge', 'config.json'));
  const setUp = !configured || (!YES && (await select({
    message: 'forge is already set up in this project',
    options: [{ value: false, label: 'Keep the current setup' }, { value: true, label: 'Set it up again' }],
  })));
  if (setUp) {
    const plan = defaultPlan(d);
    for (;;) {
      p.note(describe(plan), configured ? 'New setup' : 'Detected setup');
      if (YES) break;
      const go = await select({
        message: 'Use this setup?',
        options: [{ value: true, label: 'Yes, install it' }, { value: false, label: 'Change something' }],
      });
      if (go) break;
      await customize(plan, d);
    }
    if (!YES) await askWorktree(plan);
    p.log.success(writeSetup(root, plan));
  }
  await installPlugin(plugin);
  await buildMap(root);
  const openEditor = await chooseWorkflow(root);
  p.outro(`Done. In Claude Code: ${c.bold('/forge:run <ticket>')}  ${c.dim('· forge ui to edit the workflow · forge doctor to check tools')}`);
  if (openEditor) await startEditor(root);
}

async function addWorkflow() {
  const root = gitRoot() || process.cwd();
  if (!existsSync(join(root, '.forge', 'config.json'))) {
    console.log(c.red('No .forge/config.json. Run forge install first.'));
    process.exit(1);
  }
  const { WORKFLOW_NAME, listWorkflows, ruleTargetErrors, saveWorkflow, validateWorkflow } = await import('../scripts/lib/workflow.mjs');
  const src = argv[argv.indexOf('add') + 1];
  if (!src || src.startsWith('-')) {
    console.log('usage: forge add <file|url> [--name <name>] [--force]');
    process.exit(1);
  }
  let text;
  if (/^https?:\/\//.test(src)) {
    const url = src.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/');
    const res = await fetch(url);
    if (!res.ok) { console.log(c.red(`Cannot download ${url}: HTTP ${res.status}`)); process.exit(1); }
    text = await res.text();
  } else {
    if (!existsSync(resolve(src))) { console.log(c.red(`No file ${src}`)); process.exit(1); }
    text = readFileSync(resolve(src), 'utf8');
  }
  let wf;
  try { wf = JSON.parse(text); } catch { console.log(c.red(`${src} is not a workflow (not JSON)`)); process.exit(1); }
  const nameIdx = argv.indexOf('--name');
  const name = (nameIdx > -1 ? argv[nameIdx + 1] : wf.name || basename(src).replace(/\.json$/, '')).toLowerCase();
  if (!WORKFLOW_NAME.test(name)) { console.log(c.red(`"${name}" is not a valid workflow name: use --name with lowercase letters, digits and dashes`)); process.exit(1); }
  const errors = validateWorkflow(wf);
  if (errors.length) { console.log(c.red(`Not installed, the workflow is invalid:\n- ${errors.join('\n- ')}`)); process.exit(1); }
  if (listWorkflows(root).some((w) => w.name === name) && !argv.includes('--force')) {
    console.log(c.yellow(`A workflow named ${name} already exists. Use --name <other> to keep both, or --force to replace it.`));
    process.exit(1);
  }
  const path = saveWorkflow(root, name, wf);
  console.log(c.green(`✓ workflow ${name} installed in ${path.replace(root + '/', '')}`));
  const missing = [...new Set((wf.steps || []).map((s) => s.skill))].filter((k) => !k.startsWith('forge:'));
  if (missing.length) console.log(c.dim(`  It uses these skills, install them if you don't have them: ${missing.join(', ')}`));
  for (const w of ruleTargetErrors(wf, name, root)) console.log(c.yellow(`  ! ${w}`));
}

// The plugin has no "version" in its manifest, so Claude Code versions it by commit and an update
// brings the latest one.
function update() {
  let updated = false;
  if (!run('claude', ['--version'])) {
    console.log(c.yellow('! claude not found: update the plugin from Claude Code with /plugin'));
  } else {
    const installed = readJson(join(homedir(), '.claude', 'plugins', 'installed_plugins.json'))?.plugins?.['forge@forge'] || [];
    if (!installed.length) console.log(c.dim('  The forge plugin is not installed in Claude Code: forge install adds it.'));
    else {
      spawnSync('claude', ['plugin', 'marketplace', 'update', 'forge'], { stdio: 'inherit' });
      for (const p of installed) {
        const cwd = p.projectPath && existsSync(p.projectPath) ? p.projectPath : homedir();
        const r = spawnSync('claude', ['plugin', 'update', 'forge@forge', '--scope', p.scope], { cwd, stdio: 'inherit' });
        updated ||= r.status === 0;
      }
    }
  }
  if (existsSync(join(PLUGIN_ROOT, '.git'))) {
    console.log(c.dim(`  The forge command runs from your clone ${PLUGIN_ROOT}: git pull there to update it.`));
  } else if (PLUGIN_ROOT.includes(`${join('lib', 'node_modules')}`)) {
    console.log('Updating the forge command…');
    const r = spawnSync('npm', ['install', '-g', 'github:mathysth/forge'], { stdio: 'inherit' });
    if (r.status !== 0) console.log(c.red('✗ npm install -g github:mathysth/forge failed'));
  } else {
    console.log(c.dim('  npx github:mathysth/forge always runs the latest version.'));
  }
  if (updated) console.log(c.green('✓ Done. In a Claude Code session that is already open, run /reload-plugins.'));
}

function check() {
  const root = gitRoot() || process.cwd();
  if (!existsSync(join(root, '.forge', 'config.json'))) {
    console.log(c.red('No .forge/config.json. Run forge install.'));
    process.exit(1);
  }
  const cfg = readJson(join(root, '.forge', 'config.json'));
  console.log(cfg ? c.green('✓ config.json is valid JSON') : c.red('✗ config.json is not valid JSON'));
  const r = spawnSync(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'check'], { cwd: root, stdio: 'inherit' });
  process.exit(cfg && r.status === 0 ? 0 : 1);
}

function doctor() {
  const root = gitRoot();
  const line = (ok, label, hint = '') => console.log(`${ok ? c.green('✓') : c.yellow('·')} ${label}${hint ? c.dim(`  ${hint}`) : ''}`);
  line(has('claude'), 'claude CLI');
  line(pluginInstalled() === true, 'forge plugin in Claude Code', 'forge install');
  const cfg = root ? readJson(join(root, '.forge', 'config.json')) : null;
  const via = (name, def) => cfg?.tickets?.[name]?.via || def;
  const trackerLine = (name, label, cliOk, apiOk, hint) => {
    if (cfg && name !== cfg.tickets?.source && !cfg.tickets?.[name]) return;
    const v = via(name, name === 'gitlab' || name === 'github' ? 'cli' : 'api');
    if (v === 'mcp') return line(true, `${label} via MCP (${cfg.tickets[name].mcp_server || name})`, 'connection is checked by the agent at intake');
    return line(v === 'cli' ? cliOk : apiOk, `${label} via ${v}`, hint);
  };
  trackerLine('gitlab', 'GitLab', has('glab'), false, 'glab auth login, or via "mcp" in config');
  trackerLine('github', 'GitHub', has('gh'), false, 'gh auth login, or via "mcp" in config');
  trackerLine('linear', 'Linear', false, Boolean(process.env.LINEAR_API_KEY), 'LINEAR_API_KEY, or via "mcp" in config');
  trackerLine('jira', 'Jira', false, Boolean(process.env.JIRA_EMAIL && process.env.JIRA_API_TOKEN), 'JIRA_EMAIL + JIRA_API_TOKEN, or via "mcp" in config');
  line(has('graphify'), 'graphify', 'uv tool install graphifyy');
  if (root) {
    line(existsSync(join(root, '.forge', 'config.json')), '.forge/config.json', 'forge install');
    const wfs = JSON.parse(run(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'list'], { cwd: root }) || '[]');
    line(wfs.length > 0, `workflows: ${wfs.map((w) => `${w.name}${w.default ? ' (default)' : ''}`).join(', ') || 'none'}`, '/forge:workflow or forge ui');
    if (cfg?.worktree?.enabled) line(true, `worktrees: one per ticket in ${cfg.worktree.dir || '.forge/worktrees'}`, cfg.worktree.setup ? `then ${cfg.worktree.setup}` : '');
    line(existsSync(join(root, 'graphify-out', 'graph.json')), 'graphify-out/graph.json', 'graphify extract . --code-only');
  }
}

const cmd = argv.find((a) => !a.startsWith('-'));
const portIdx = argv.indexOf('--port');
switch (cmd) {
  case 'install': await install(); break;
  case 'ui': {
    const root = gitRoot() || process.cwd();
    await startEditor(root, portIdx > -1 ? Number(argv[portIdx + 1]) : 4747);
    break;
  }
  case 'check': check(); break;
  case 'doctor': doctor(); break;
  case 'add': await addWorkflow(); break;
  case 'update': update(); break;
  default:
    console.log(`forge — project harness for coding agents

  forge install [--yes]   set up forge in the current project (--yes: detected defaults)
  forge ui [--port N]     open the workflow editor in your browser
  forge check             validate .forge/config.json and the project's workflows
  forge doctor            show which tools forge can use here
  forge add <file|url>    install a workflow someone shared with you (--name, --force)
  forge update            update the Claude Code plugin and the forge command`);
}
process.exit(0);
