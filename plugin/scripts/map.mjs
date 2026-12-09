#!/usr/bin/env node
// map.mjs: the Graphify code map agents ask before reading code, to find their way in fewer tokens.
// Graphify (uv tool install graphifyy) writes graphify-out/ at the repository root, ignored by git, so
// a ticket's worktree starts without it: refresh copies the main checkout's map there, then updates it
// to the code on disk (local, no LLM). A stamp of HEAD and the working tree skips the update when
// nothing changed since the last one, so every step can call it.
//
// Commands:
//   map.mjs refresh   bring the map of the current repository up to date and print how to use it
import { createHash } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fail } from './lib/cli.mjs';
import { findProjectRoot, loadConfig } from './lib/config.mjs';

const git = (args, cwd) => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 }).trim();
  } catch {
    return null;
  }
};

const here = git(['rev-parse', '--show-toplevel'], process.cwd()) || process.cwd();
const commonDir = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], here);
const main = commonDir ? dirname(commonDir) : here;
const root = findProjectRoot(here) || findProjectRoot(main);
const graphify = (root && loadConfig(root).map?.graphify) || {};
const out = graphify.out || 'graphify-out';
const graph = join(here, out, 'graph.json');
const stampFile = join(here, out, '.forge-stamp');

const USAGE = `Ask the map before grep or opening files, and open only what it points to:
  graphify query "<concept from the ticket>" --budget 1500   code related to a concept (raise --budget only if the answer was cut)
  graphify explain "<Symbol>"                                 what a class or function is and what it connects to
  graphify affected "<Symbol>"                                what depends on it: callers, importers, tests to re-check
  graphify path "<A>" "<B>"                                   how two parts of the code are linked
Exit code 3: the name is ambiguous, pick one of the listed candidates. 4: no match, try another word or grep.
Do not read ${out}/GRAPH_REPORT.md in full (it is large); its first 20 lines summarize the project.
The map points to code, it is not evidence: every claim still needs a file:line you read.`;

function onPath(cmd) {
  try {
    execSync(`command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function stamp() {
  const head = git(['rev-parse', 'HEAD'], here) || '';
  const outside = ['--', '.', `:(exclude)${out}`];
  const status = git(['status', '--porcelain=v1', '-uall', ...outside], here) || '';
  const diff = git(['diff', 'HEAD', ...outside], here) || '';
  return createHash('sha1').update(`${head}\n${status}\n${diff}`).digest('hex');
}

function refresh() {
  if (!onPath('graphify')) return console.log('No code map: Graphify is not installed (uv tool install graphifyy). Find code with grep and an Explore subagent.');
  let copied = false;
  if (!existsSync(graph) && here !== main && existsSync(join(main, out, 'graph.json'))) {
    cpSync(join(main, out), join(here, out), { recursive: true });
    copied = true;
  }
  if (!existsSync(graph)) return console.log(`No code map yet: run \`${graphify.extract || 'graphify extract . --code-only'}\` at the repository root, or forge install. Find code with grep and an Explore subagent.`);

  const current = stamp();
  const previous = existsSync(stampFile) ? readFileSync(stampFile, 'utf8').trim() : '';
  let note = 'already up to date with the code on disk';
  if (current !== previous) {
    try {
      execSync(graphify.update || 'graphify update .', { cwd: here, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10 * 60 * 1000 });
      writeFileSync(stampFile, `${current}\n`);
      note = copied ? 'copied from the main checkout and updated to this worktree' : 'updated to the code on disk';
    } catch (err) {
      note = `could not be updated (${String(err.stderr || err.message).trim().split('\n').pop()}), so it may miss the latest changes`;
    }
  }
  console.log(`Code map ${resolve(graph)}: ${note}.\n${USAGE}`);
}

switch (process.argv[2] || 'refresh') {
  case 'refresh':
    refresh();
    break;
  default:
    fail('usage: map.mjs refresh');
}
