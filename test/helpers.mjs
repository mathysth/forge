// Shared helpers for forge's tests: throwaway git projects with forge installed, the plugin's
// scripts run as the agent runs them, and fake executables (graphify, glab, gh) put first on PATH.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SCRIPTS = join(REPO, 'plugin', 'scripts');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' }).trim();

// A git repository with one commit on "main" and, unless config is null, .forge/config.json.
// Removed when the test ends if t is given.
export function makeProject(t, { config = {}, workflows = {}, files = { 'README.md': 'hello\n' } } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-test-'));
  t?.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, 'init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) writeFile(dir, file, text);
  git(dir, 'add', '.');
  git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  if (config) writeFile(dir, '.forge/config.json', JSON.stringify({ version: 1, project: { name: 'test' }, tickets: { source: 'file' }, ...config }, null, 2));
  for (const [name, workflow] of Object.entries(workflows)) writeFile(dir, `.forge/workflows/${name}.json`, JSON.stringify(workflow, null, 2));
  return dir;
}

export function writeFile(dir, file, text) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

export function commit(dir, message = 'change') {
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', message);
}

// Runs plugin/scripts/<script> in cwd. Returns { code, stdout, stderr, json } (json when stdout parses).
export function runScript(script, args, { cwd, env = {}, input } = {}) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], {
    cwd, input, encoding: 'utf8', env: { ...process.env, ...env },
  });
  let json;
  try {
    json = JSON.parse(result.stdout);
  } catch { /* not JSON */ }
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

// A folder of fake executables. Each is a shell script; put the folder first on PATH with pathWith().
export function fakeBin(t, scripts) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-bin-'));
  t?.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  }
  return dir;
}

export const pathWith = (dir) => `${dir}:${process.env.PATH}`;
