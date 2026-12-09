// Helpers shared by the forge command (bin/forge.mjs and the files in this folder): run other
// programs, read JSON, colors in the terminal, open the web app.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { PLUGIN_ROOT } from '../plugin/scripts/lib/config.mjs';

export { PLUGIN_ROOT };
export const SCRIPTS = join(PLUGIN_ROOT, 'scripts');
// The forge repository or package: the plugin, the forge command and the web app.
export const FORGE_HOME = dirname(PLUGIN_ROOT);

export const c = {
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
};

// The program's trimmed output, or null when it is missing or fails.
export function run(bin, args, opts = {}) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
  } catch {
    return null;
  }
}

export const has = (bin) => run('sh', ['-c', `command -v ${bin}`]) !== null;

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export const gitRoot = () => run('git', ['rev-parse', '--show-toplevel']);

// true or false from `claude plugin list`; null when Claude Code cannot be asked.
export function isPluginInstalled() {
  const out = run('claude', ['plugin', 'list', '--json']);
  if (!out) return null;
  try {
    const list = JSON.parse(out);
    return (Array.isArray(list) ? list : list.plugins || []).some((plugin) => String(plugin.id || plugin.name || '').startsWith('forge@') || plugin.name === 'forge');
  } catch {
    return /forge@forge/.test(out);
  }
}

// Starts forge's web app for this project and opens it in the browser; resolves when it stops.
// By default it runs in Docker (app/compose.yaml); with docker: false, plugin/scripts/ui.mjs runs here directly.
export function startEditor(root, port = 4747, { docker = true } = {}) {
  const url = `http://localhost:${port}`;
  let server;
  let container = null;
  if (docker) {
    if (!has('docker')) {
      console.log(c.red('Docker is not installed. Install it, or run forge ui --no-docker.'));
      return Promise.resolve();
    }
    const home = homedir();
    if (root !== home && !root.startsWith(home + '/')) {
      console.log(c.red(`The app only sees your home folder (${home}) and this project is outside it. Run forge ui --no-docker.`));
      return Promise.resolve();
    }
    const { uid, gid } = userInfo();
    // Without a terminal, docker compose run can exit and leave its container holding the port:
    // name it, remove a leftover one before starting and remove it again when forge ui stops.
    container = `forge-ui-${port}`;
    removeContainer(container);
    server = spawn('docker', ['compose', '-f', join(FORGE_HOME, 'app', 'compose.yaml'), '-p', `forge-ui-${port}`, 'run', '--rm', '--build', '--service-ports', '--name', container, 'ui'], {
      stdio: 'inherit',
      env: {
        ...process.env, FORGE_PROJECT: root, FORGE_PORT: String(port), FORGE_UID: String(uid), FORGE_GID: String(gid),
        // Names only: the app shows which credentials and tracker CLIs this machine has, never their values.
        FORGE_HOST_ENV: Object.keys(process.env).filter((k) => /TOKEN|KEY|EMAIL/.test(k)).join(','),
        FORGE_HOST_CLI: ['glab', 'gh'].filter(has).join(','),
      },
    });
  } else {
    server = spawn(process.execPath, [join(SCRIPTS, 'ui.mjs'), '--port', String(port)], { cwd: root, stdio: 'inherit' });
  }
  console.log(`\n${c.bold('forge')} → ${url}  ${c.dim('(Ctrl+C to stop)')}`);
  whenUp(url).then((up) => up && (openBrowser(url) || console.log(`Open ${url} in your browser.`)));
  const forward = (signal) => server.kill(signal);
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);
  return new Promise((done) => server.on('exit', (code) => {
    process.off('SIGINT', forward);
    process.off('SIGTERM', forward);
    if (container) removeContainer(container);
    done(code);
  }));
}

function removeContainer(name) {
  try {
    execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  } catch { /* no such container */ }
}

// The first Docker build takes a while: wait for the server to answer before opening the page.
async function whenUp(url, timeoutMs = 300_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      await fetch(`${url}/api/state`);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return false;
}

function openBrowser(url) {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  if (!has(opener)) return false;
  spawn(opener, [url], { stdio: 'ignore', detached: true }).unref();
  return true;
}
