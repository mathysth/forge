#!/usr/bin/env node
// The contract is the definition of done for a run. Agents never edit contract.json by hand
// (the guard hook blocks it once the file exists); every change goes through this script so it is
// validated and logged.
//   contract.mjs check <run_dir>
//   contract.mjs set <run_dir> <R-id> <pass|fail|unverified|unverifiable> --by <step> --evidence "<text>"
//   contract.mjs amend <run_dir> --add "<requirement>" --source "<where>" --reason "<why>"
//   contract.mjs amend <run_dir> --drop <R-id> --reason "<why>"
//   contract.mjs summary <run_dir>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findProjectRoot } from './lib/config.mjs';

const STATUSES = ['pass', 'fail', 'unverified', 'unverifiable'];
const VERIFY = ['browser', 'cli', 'test', 'review', 'none'];

function fail(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

function parseOpts(args) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[++i];
    else positional.push(args[i]);
  }
  return { positional, opts };
}

function contractPath(runDirArg) {
  const root = findProjectRoot() || process.cwd();
  return join(resolve(root, runDirArg), 'contract.json');
}

function load(runDirArg) {
  const p = contractPath(runDirArg);
  if (!existsSync(p)) fail(`no contract at ${p}`);
  return { path: p, contract: JSON.parse(readFileSync(p, 'utf8')) };
}

function save(path, contract) {
  writeFileSync(path, JSON.stringify(contract, null, 2) + '\n');
}

export function validate(contract) {
  const errors = [];
  if (!contract.ticket?.id) errors.push('ticket.id is required');
  if (!Array.isArray(contract.requirements) || contract.requirements.length === 0) errors.push('requirements must be a non-empty array');
  const ids = new Set();
  for (const [i, r] of (contract.requirements || []).entries()) {
    const where = `requirements[${i}]`;
    if (!/^R\d+$/.test(r.id || '')) errors.push(`${where}.id must look like R1, R2…`);
    if (ids.has(r.id)) errors.push(`${where}.id ${r.id} is duplicated`);
    ids.add(r.id);
    if (!r.text || r.text.length < 8) errors.push(`${where}.text must state an observable behavior`);
    if (!r.source) errors.push(`${where}.source is required (description, comment <author/date>, linked ticket, implicit)`);
    if (!VERIFY.includes(r.verify)) errors.push(`${where}.verify must be one of ${VERIFY.join('|')}`);
    if (r.results && typeof r.results !== 'object') errors.push(`${where}.results must be an object keyed by step id`);
  }
  return errors;
}

function aggregate(r) {
  if (r.dropped) return 'dropped';
  const values = Object.values(r.results || {}).map((x) => x.status);
  if (values.includes('fail')) return 'fail';
  if (values.length && values.every((v) => v === 'pass')) return 'pass';
  if (r.verify === 'none' || values.includes('unverifiable')) return 'unverifiable';
  return 'unverified';
}

const [cmd, ...rest] = process.argv.slice(2);
const { positional, opts } = parseOpts(rest);
const runDir = positional[0] || fail('missing <run_dir>');

if (cmd === 'check') {
  const { contract } = load(runDir);
  const errors = validate(contract);
  if (errors.length) fail(`contract invalid:\n- ${errors.join('\n- ')}`);
  process.stdout.write(`contract ok: ${contract.requirements.length} requirements\n`);
} else if (cmd === 'set') {
  const [, id, status] = positional;
  if (!STATUSES.includes(status)) fail(`status must be one of ${STATUSES.join('|')}`);
  if (!opts.by) fail('--by <step id> is required');
  if (!opts.evidence && status !== 'unverified') fail('--evidence is required: what was observed, command output, request and status, file:line');
  const { path, contract } = load(runDir);
  const r = contract.requirements.find((x) => x.id === id);
  if (!r) fail(`unknown requirement ${id}`);
  r.results = r.results || {};
  r.results[opts.by] = { status, evidence: opts.evidence || '', at: new Date().toISOString() };
  save(path, contract);
  process.stdout.write(`${id} ${opts.by}=${status} (overall ${aggregate(r)})\n`);
} else if (cmd === 'amend') {
  if (!opts.reason) fail('--reason is required');
  const { path, contract } = load(runDir);
  contract.history = contract.history || [];
  if (opts.add) {
    if (!opts.source) fail('--source is required when adding a requirement');
    const next = Math.max(0, ...contract.requirements.map((r) => Number(r.id.slice(1)))) + 1;
    const r = { id: `R${next}`, text: opts.add, source: opts.source, kind: opts.kind || 'explicit', verify: opts.verify || 'review', results: {} };
    contract.requirements.push(r);
    contract.history.push({ at: new Date().toISOString(), action: 'add', id: r.id, reason: opts.reason });
    process.stdout.write(`added ${r.id}\n`);
  } else if (opts.drop) {
    const r = contract.requirements.find((x) => x.id === opts.drop);
    if (!r) fail(`unknown requirement ${opts.drop}`);
    r.dropped = true;
    contract.history.push({ at: new Date().toISOString(), action: 'drop', id: r.id, reason: opts.reason });
    process.stdout.write(`dropped ${r.id}\n`);
  } else fail('amend needs --add or --drop');
  save(path, contract);
} else if (cmd === 'summary') {
  const { contract } = load(runDir);
  const rows = contract.requirements.map((r) => ({ id: r.id, overall: aggregate(r), verify: r.verify, text: r.text, results: r.results || {} }));
  const count = (s) => rows.filter((r) => r.overall === s).length;
  process.stdout.write(JSON.stringify({
    ticket: contract.ticket,
    totals: { pass: count('pass'), fail: count('fail'), unverified: count('unverified'), unverifiable: count('unverifiable'), dropped: count('dropped') },
    requirements: rows,
  }, null, 2) + '\n');
} else {
  fail('usage: contract.mjs check|set|amend|summary <run_dir> …');
}
