// `forge install [--yes]`: set forge up in the current git repository.
//
//   1. Look at the project (detect.mjs) and propose a setup: tracker, base branch, report language,
//      app tests, checks, principles, blocked git commands, where forge's files live.
//   2. The user keeps it or changes any part, then chooses whether each ticket gets its own worktree.
//   3. Write .forge/config.json and the .forge/ folders, and keep them out of git or not.
//   4. Add the forge plugin to Claude Code, build the code map with Graphify if it is installed,
//      and offer to create the first workflow (web editor or a template).
// --yes takes what was detected and asks nothing.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { detect } from './detect.mjs';
import { FORGE_HOME, PLUGIN_ROOT, SCRIPTS, c, gitRoot, has, isPluginInstalled, readJson, run, startEditor } from './shell.mjs';

const TRACKERS = { gitlab: 'GitLab', github: 'GitHub', linear: 'Linear', jira: 'Jira', file: 'Markdown files' };
const CLI = { gitlab: 'glab', github: 'gh' };
const MARKETPLACE = existsSync(join(FORGE_HOME, '.git')) ? FORGE_HOME : 'mathysth/forge';

// Git commands agents can be kept from running. Each choice expands to the patterns the guard hook
// matches (config git.blocked). Preselected: those listed in templates/config.json.
const GIT_GUARDS = [
  { value: 'push', label: 'push', hint: 'every push, a ship step included', patterns: ['push'] },
  { value: 'force-push', label: 'force push', hint: 'push --force, push -f', patterns: ['push --force', 'push -f'] },
  { value: 'delete-branch', label: 'delete a branch', hint: 'push --delete, branch -D', patterns: ['push --delete', 'branch -D'] },
  { value: 'commit', label: 'commit', hint: 'every commit, a ship step included', patterns: ['commit'] },
  { value: 'amend', label: 'commit --amend', patterns: ['commit --amend'] },
  { value: 'reset', label: 'reset --hard', patterns: ['reset --hard'] },
  { value: 'rebase', label: 'rebase', patterns: ['rebase'] },
  { value: 'clean', label: 'clean -f', hint: 'deletes untracked files', patterns: ['clean -f', 'clean --force', 'clean -fd', 'clean -df', 'clean -fdx', 'clean -xfd'] },
];
const DEFAULT_GIT_BLOCKED = readJson(join(PLUGIN_ROOT, 'templates', 'config.json'))?.git?.blocked || [];
const DEFAULT_GIT_GUARDS = GIT_GUARDS.filter((g) => g.patterns.every((p) => DEFAULT_GIT_BLOCKED.includes(p))).map((g) => g.value);

let p; // @clack/prompts, loaded when install starts
let YES = false;

export async function install({ yes }) {
  p = await import('@clack/prompts');
  YES = yes;
  const root = gitRoot();
  if (!root) {
    console.log(c.red('Run forge install inside a git repository.'));
    process.exit(1);
  }
  p.intro(`${c.bold('forge')} ${c.dim(root)}`);
  const spinner = p.spinner();
  spinner.start('Looking at your project');
  const detected = detect(root);
  const pluginInstalled = has('claude') ? isPluginInstalled() : null;
  spinner.stop('Project analysed');

  const configured = existsSync(join(root, '.forge', 'config.json'));
  const setUp = !configured || (!YES && (await select({
    message: 'forge is already set up in this project',
    options: [{ value: false, label: 'Keep the current setup' }, { value: true, label: 'Set it up again' }],
  })));
  if (setUp) {
    const plan = proposedPlan(detected);
    for (;;) {
      p.note(describe(plan), configured ? 'New setup' : 'Detected setup');
      if (YES) break;
      const accepted = await select({
        message: 'Use this setup?',
        options: [{ value: true, label: 'Yes, install it' }, { value: false, label: 'Change something' }],
      });
      if (accepted) break;
      await changePlan(plan, detected);
    }
    if (!YES) await askWorktree(plan);
    p.log.success(writeSetup(root, plan));
  }
  await installPlugin(pluginInstalled);
  await buildCodeMap(root);
  const openEditor = await chooseWorkflow(root);
  p.outro(`Done. In Claude Code: ${c.bold('/forge:run <ticket>')}  ${c.dim('· forge ui to edit the workflow · forge doctor to check tools')}`);
  if (openEditor) await startEditor(root);
}

// ---------------------------------------------------------------------------------------------
// The setup: proposed from what was detected, shown, changed by the user
// ---------------------------------------------------------------------------------------------

function proposedPlan(detected) {
  const lang = (process.env.LANG || '').slice(0, 2).toLowerCase();
  return {
    source: detected.tracker,
    trackers: detected.tracker === 'file' ? [] : [{ name: detected.tracker, via: defaultVia(detected.tracker) }],
    base: detected.base,
    pattern: 'tracker',
    lang: /^[a-z]{2}$/.test(lang) ? lang : 'en',
    runtime: detected.url ? { kind: 'browser', url: detected.url, browser: 'claude-in-chrome', start_hint: 'npm start' } : { kind: 'none' },
    onEdit: detected.onEdit,
    verify: detected.verify,
    principles: ['solid'],
    gitBlocked: DEFAULT_GIT_GUARDS,
    storage: 'local',
    worktree: { enabled: false, copy: detected.envFiles, setup: '' },
  };
}

// The tracker's CLI when it is installed; otherwise an MCP server (an API token for Jira).
function defaultVia(name) {
  if (CLI[name]) return has(CLI[name]) ? 'cli' : 'mcp';
  return name === 'jira' ? 'api' : 'mcp';
}

function describe(plan) {
  const via = (t) => {
    if (t.via === 'cli') return `${CLI[t.name]}${has(CLI[t.name]) ? '' : c.yellow(' (not installed)')}`;
    if (t.via === 'mcp') return `MCP server "${t.mcp_server || t.name}"`;
    return 'API key';
  };
  const toolName = (command) => command.replace(/^(npx|vendor\/bin\/)\s*/, '').replace(/^vendor\/bin\//, '').split(' ')[0];
  const rt = plan.runtime;
  const appTests = rt.kind === 'browser' ? `${rt.url} in ${rt.browser === 'playwright' ? 'Playwright' : 'your Chrome'}`
    : rt.kind === 'api' ? `HTTP API at ${rt.url}` : rt.kind === 'cli' ? 'command-line tool' : 'none';
  const blocked = GIT_GUARDS.filter((g) => plan.gitBlocked.includes(g.value)).map((g) => g.label);
  const rows = [
    ['Tickets', plan.source === 'file' ? 'Markdown files in .forge/tickets/' : plan.trackers.map((t) => `${TRACKERS[t.name]} via ${via(t)}`).join(' + ')],
    ['Branches', `from ${plan.base}, ${plan.pattern === 'tracker' ? 'named like the ticket (1794-title)' : `named ${plan.pattern}`}`],
    ['Language', `reports in ${plan.lang}`],
    ['App tests', appTests],
    ['Checks', [...plan.onEdit.map((k) => `${toolName(k.run)} after each edit`), ...plan.verify.map((k) => `${k.name} before review`)].join(', ') || 'none detected'],
    ['Principles', plan.principles.length ? plan.principles.map((x) => x.toUpperCase()).join(', ') : 'none'],
    ['Git', blocked.length ? `agents can't ${blocked.join(', ')}` : 'nothing blocked'],
    ['Worktrees', plan.worktree.enabled ? `one per ticket in .forge/worktrees/${plan.worktree.setup ? `, then ${plan.worktree.setup}` : ''}` : 'off, tickets are worked on in this checkout'],
    ['forge files', plan.storage === 'local' ? '.forge/ stays on your machine (git exclude)' : '.forge/ committed, runs ignored'],
    ['Code map', has('graphify') ? 'Graphify, built locally' : 'skipped (Graphify not installed)'],
  ];
  return rows.map(([label, value]) => `${c.dim(label.padEnd(12))}${value}`).join('\n');
}

async function changePlan(plan, detected) {
  await askTrackers(plan, detected);
  await askBranches(plan);
  await askLanguage(plan);
  await askRuntime(plan, detected);
  await askChecks(plan, detected);
  plan.principles = (await confirm({ message: 'Agents apply and check SOLID on the code they write?', initialValue: plan.principles.length > 0 })) ? ['solid'] : [];
  plan.gitBlocked = await multiselect({
    message: 'Git commands agents may never run (Space to toggle, Enter to confirm)',
    initialValues: plan.gitBlocked,
    required: false,
    options: GIT_GUARDS.map(({ value, label, hint }) => ({ value, label, hint })),
  });
  plan.storage = await select({
    message: 'forge files (.forge/)',
    initialValue: plan.storage,
    options: [
      { value: 'local', label: 'Keep them on my machine', hint: 'git exclude, team .gitignore untouched' },
      { value: 'shared', label: 'Commit them for the team', hint: 'runs and code map ignored' },
    ],
  });
}

async function askTrackers(plan, detected) {
  plan.source = await select({
    message: 'Where are the tickets?',
    initialValue: plan.source,
    options: Object.entries(TRACKERS).map(([value, label]) => ({ value, label, hint: value === detected.tracker ? 'detected' : undefined })),
  });
  plan.trackers = [];
  if (plan.source === 'file') return;
  plan.trackers.push(await askTracker(plan.source));
  const others = await multiselect({
    message: 'Some tickets also come from another tool? (Space to pick, Enter to skip)',
    options: Object.keys(CLI).concat('linear', 'jira').filter((n) => n !== plan.source).map((value) => ({ value, label: TRACKERS[value] })),
  });
  for (const other of others) plan.trackers.push(await askTracker(other));
}

async function askTracker(name) {
  const tracker = { name };
  tracker.via = await select({
    message: `How do agents reach ${TRACKERS[name]}?`,
    initialValue: defaultVia(name),
    options: [
      ...(CLI[name] ? [{ value: 'cli', label: `${CLI[name]} CLI`, hint: has(CLI[name]) ? 'installed' : 'not installed' }] : []),
      ...(name === 'linear' ? [{ value: 'api', label: 'API key', hint: 'LINEAR_API_KEY' }] : []),
      ...(name === 'jira' ? [{ value: 'api', label: 'API token', hint: 'JIRA_EMAIL + JIRA_API_TOKEN' }] : []),
      { value: 'mcp', label: 'MCP server', hint: 'connected in Claude Code (/mcp) or a claude.ai connector' },
    ],
  });
  if (tracker.via === 'mcp') tracker.mcp_server = await text({ message: 'MCP server name, as shown in /mcp', initialValue: name });
  if (name === 'jira') tracker.base_url = await text({ message: 'Jira URL', placeholder: 'https://your-team.atlassian.net' });
  if (name === 'linear') tracker.team = await text({ message: 'Linear team key (optional)', placeholder: 'ENG' });
  return tracker;
}

async function askBranches(plan) {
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
}

async function askLanguage(plan) {
  const lang = await select({ message: 'Language of reports', initialValue: ['en', 'fr'].includes(plan.lang) ? plan.lang : 'other', options: [{ value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'other', label: 'Other' }] });
  plan.lang = lang === 'other' ? await text({ message: 'Language code', placeholder: 'de, es…' }) : lang;
}

// How a step can test the change in the running app, like a person would.
async function askRuntime(plan, detected) {
  const kind = await select({
    message: 'Can a step test the change in the running app, like you would by hand?',
    initialValue: plan.runtime.kind,
    options: [
      { value: 'browser', label: 'Yes, a web app in the browser', hint: detected.url ? `detected ${detected.url}` : undefined },
      { value: 'api', label: 'Yes, an HTTP API' },
      { value: 'cli', label: 'Yes, a command-line tool' },
      { value: 'none', label: 'No' },
    ],
  });
  plan.runtime = { kind };
  if (kind === 'browser' || kind === 'api') plan.runtime.url = await text({ message: 'Local URL', initialValue: detected.url || 'http://localhost:3000' });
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
}

async function askChecks(plan, detected) {
  const all = [...detected.onEdit.map((k) => ({ ...k, when: 'edit' })), ...detected.verify.map((k) => ({ ...k, when: 'verify' }))];
  if (!all.length) return;
  const picked = await multiselect({
    message: 'Checks to run (Space to toggle)',
    initialValues: all.map((k) => k.run),
    options: all.map((k) => ({ value: k.run, label: k.run, hint: k.when === 'edit' ? 'after each edit' : 'before review' })),
  });
  plan.onEdit = detected.onEdit.filter((k) => picked.includes(k.run));
  plan.verify = detected.verify.filter((k) => picked.includes(k.run));
}

// Asked on every interactive install, even when the proposed setup is kept.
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

// ---------------------------------------------------------------------------------------------
// Writing the setup
// ---------------------------------------------------------------------------------------------

function writeSetup(root, plan) {
  const config = {
    version: 1,
    project: { name: basename(root), report_language: plan.lang },
    tickets: ticketsConfig(plan),
    branch: { base: plan.base, pattern: plan.pattern },
    worktree: { enabled: plan.worktree.enabled, dir: '.forge/worktrees', copy: plan.worktree.copy, setup: plan.worktree.setup },
    checks: { on_edit: plan.onEdit, verify: plan.verify },
    principles: plan.principles,
    runtime: plan.runtime,
    git: { blocked: GIT_GUARDS.filter((g) => plan.gitBlocked.includes(g.value)).flatMap((g) => g.patterns) },
  };
  for (const dir of ['rules', 'features', 'calibration', 'principles']) mkdirSync(join(root, '.forge', dir), { recursive: true });
  writeFileSync(join(root, '.forge', 'config.json'), JSON.stringify(config, null, 2) + '\n');

  if (plan.storage === 'local') {
    const exclude = resolve(root, run('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: root }) || '.git/info/exclude');
    addIgnoreLines(exclude, ['.forge/', 'graphify-out/']);
    return 'Wrote .forge/config.json (kept out of git via .git/info/exclude)';
  }
  addIgnoreLines(join(root, '.gitignore'), ['.forge/runs/', '.forge/worktrees/', 'graphify-out/']);
  return 'Wrote .forge/config.json (.forge/runs/, .forge/worktrees/ and graphify-out/ added to .gitignore)';
}

function ticketsConfig(plan) {
  const tickets = { source: plan.source };
  for (const t of plan.trackers) {
    const entry = { via: t.via };
    for (const key of ['mcp_server', 'repo', 'team', 'base_url']) if (t[key]) entry[key] = t[key];
    if (t.name === 'linear' && t.via === 'api') entry.api_key_env = 'LINEAR_API_KEY';
    if (t.name === 'jira' && t.via === 'api') Object.assign(entry, { email_env: 'JIRA_EMAIL', token_env: 'JIRA_API_TOKEN' });
    tickets[t.name] = entry;
  }
  return tickets;
}

// Appends the lines the file does not have yet, under a "# forge" heading.
function addIgnoreLines(file, lines) {
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const missing = lines.filter((l) => !current.split('\n').includes(l));
  if (!missing.length) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${current && !current.endsWith('\n') ? '\n' : ''}# forge\n${missing.join('\n')}\n`);
}

// ---------------------------------------------------------------------------------------------
// Plugin, code map, first workflow
// ---------------------------------------------------------------------------------------------

async function installPlugin(installed) {
  if (!has('claude')) return p.log.warn(`Claude Code CLI not found. Later, in Claude Code: /plugin marketplace add ${MARKETPLACE}, then /plugin install forge@forge`);
  if (installed) return p.log.success('forge plugin already in Claude Code');
  if (YES) return p.log.warn(`forge plugin not installed (skipped with --yes): claude plugin marketplace add ${MARKETPLACE} && claude plugin install forge@forge`);
  if (!(await confirm({ message: 'Add the forge plugin to Claude Code (all your projects)?', initialValue: true }))) return;
  const spinner = p.spinner();
  const label = 'Installing the forge plugin';
  spinner.start(label);
  const added = await runWithSpinner(spinner, label, 'claude', ['plugin', 'marketplace', 'add', MARKETPLACE]);
  const result = added.status === 0 ? await runWithSpinner(spinner, label, 'claude', ['plugin', 'install', 'forge@forge', '--scope', 'user']) : added;
  if (result.status === 0) spinner.stop('forge plugin installed (restart open Claude Code sessions)');
  else spinner.error(`Plugin install failed: ${result.output.trim().split('\n').slice(-3).join(' ')}`);
}

// Graphify maps the code into graphify-out/, which every step that reads code queries first.
async function buildCodeMap(root) {
  if (!has('graphify')) return p.log.warn(`No code map: agents will read folders instead, which costs more tokens. Install Graphify with ${c.dim('uv tool install graphifyy')}, then rerun forge install`);
  if (existsSync(join(root, 'graphify-out', 'graph.json'))) return p.log.success('Code map already built (graphify-out/)');
  if (!YES && !(await confirm({ message: 'Build the code map with Graphify now? (local, nothing leaves your machine)', initialValue: true }))) return;
  const spinner = p.spinner();
  const label = 'Mapping the code with Graphify';
  p.log.info(c.dim('This can take a few minutes on a large repository.'));
  spinner.start(label);
  const result = await runWithSpinner(spinner, label, 'graphify', ['extract', '.', '--code-only'], { cwd: root });
  if (result.status === 0) spinner.stop('Code map built (graphify-out/)');
  else spinner.error(`Graphify failed: ${result.output.trim().split('\n').slice(-2).join(' ')}`);
}

// Returns true when the user wants the web editor opened at the end.
async function chooseWorkflow(root) {
  const existing = JSON.parse(run(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'list'], { cwd: root }) || '[]');
  const exists = existing.length > 0;
  if (YES) {
    if (!exists) p.log.info('No workflow yet: run forge ui, or /forge:workflow in Claude Code');
    return false;
  }
  const how = await select({
    message: exists ? `Workflows: ${existing.map((w) => w.name).join(', ')}. Edit or add one now?` : 'Last step: your workflow (forge imposes none)',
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
  const saved = spawnSync(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'save', name, join(PLUGIN_ROOT, 'templates', 'workflows', `${id}.json`)], { cwd: root, encoding: 'utf8' });
  if (saved.status !== 0) {
    p.log.error(`Could not save the template: ${saved.stderr.trim()}`);
    return false;
  }
  p.log.success(`Saved .forge/workflows/${name}.json`);
  return confirm({ message: 'Open the web editor to adjust it?', initialValue: false });
}

// ---------------------------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------------------------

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

// Runs a command without blocking, so the spinner keeps moving, and shows the elapsed time and the
// command's last output line: a long step must not look like a crash.
function runWithSpinner(spinner, label, bin, args, opts = {}) {
  return new Promise((done) => {
    const started = Date.now();
    let output = '';
    let lastLine = '';
    const show = () => {
      const seconds = Math.round((Date.now() - started) / 1000);
      spinner.message(`${label} ${c.dim(`${seconds}s${lastLine ? ` · ${lastLine.slice(0, 60)}` : ''}`)}`);
    };
    const timer = setInterval(show, 1000);
    const child = spawn(bin, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (data) => {
      output += data;
      const line = String(data).split(/\r?\n|\r/).map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(Boolean).pop();
      if (line) {
        lastLine = line;
        show();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => { clearInterval(timer); done({ status: 1, output: err.message }); });
    child.on('close', (status) => { clearInterval(timer); done({ status, output }); });
  });
}
