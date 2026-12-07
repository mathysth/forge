// Helpers shared by the forge command (bin/forge.mjs and the files in this folder): run other
// programs, read JSON, colors in the terminal, open the workflow editor.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLUGIN_ROOT } from '../scripts/lib/config.mjs';

export { PLUGIN_ROOT };
export const SCRIPTS = join(PLUGIN_ROOT, 'scripts');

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

// Starts scripts/ui.mjs for this project and opens it in the browser; resolves when it stops.
export function startEditor(root, port = 4747) {
  const url = `http://localhost:${port}`;
  console.log(`\n${c.bold('Workflow editor')} → ${url}  ${c.dim('(Ctrl+C to stop)')}`);
  const server = spawn(process.execPath, [join(SCRIPTS, 'ui.mjs'), '--port', String(port)], { cwd: root, stdio: 'inherit' });
  setTimeout(() => openBrowser(url) || console.log(`Open ${url} in your browser.`), 600);
  return new Promise((done) => server.on('exit', done));
}

function openBrowser(url) {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  if (!has(opener)) return false;
  spawn(opener, [url], { stdio: 'ignore', detached: true }).unref();
  return true;
}
