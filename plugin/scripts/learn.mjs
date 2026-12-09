#!/usr/bin/env node
// learn.mjs: what forge:correct reads to turn recurring questions, failures and lessons into rules.
//   learn.mjs pending        Runs not read since they last changed, and whether learning is on.
//   learn.mjs collect        Their traces and those of every recent run, plus the existing rules (JSON).
//   learn.mjs mark <run…>    Record that these runs were read (after the rules are written).
// Works from the project or from one of its worktrees: runs and rules live in the main checkout.
import { fail, parseArgs, printJson } from './lib/cli.mjs';
import { collect, learningEnabled, learningRoot, markMined, pendingRuns } from './lib/learn.mjs';

const { positional } = parseArgs(process.argv.slice(2));
const [command, ...runs] = positional;
const root = learningRoot();
if (!root) fail('forge: no .forge/config.json here or above');

if (command === 'pending') printJson({ enabled: learningEnabled(root), runs: pendingRuns(root) });
else if (command === 'collect') printJson(collect(root));
else if (command === 'mark') {
  if (!runs.length) fail('usage: learn.mjs mark <run_dir…> (as listed in "pending")');
  printJson({ ok: true, marked: markMined(root, runs) });
} else fail('usage: learn.mjs pending | collect | mark <run_dir…>');
