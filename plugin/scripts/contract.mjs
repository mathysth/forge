#!/usr/bin/env node
// contract.mjs: the definition of done of a run.
//
// The plan step turns the ticket into a contract: numbered requirements (R1, R2…), each an observable
// behavior with where it comes from and how it will be proven (browser, cli, test, review, none).
// The checks then record, per requirement, what they saw. The report reads the summary.
//
// Agents never edit contract.json by hand (the guard hook blocks it once it exists): every change goes
// through this script, so the file stays valid and each added or dropped requirement keeps its reason.
//
// Commands:
//   contract.mjs check <run_dir>
//       Validate the contract the plan step wrote.
//   contract.mjs set <run_dir> <R-id> <pass|fail|unverified|unverifiable> --by <step> --evidence "<text>"
//       Record what a step saw for a requirement.
//   contract.mjs amend <run_dir> --add "<requirement>" --source "<where>" --reason "<why>" [--verify <how>]
//   contract.mjs amend <run_dir> --drop <R-id> --reason "<why>"
//       Change the scope during the run, with a reason kept in the contract's history.
//   contract.mjs summary <run_dir>
//       Overall status per requirement and totals, as JSON.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fail, parseArgs, printJson } from './lib/cli.mjs';
import { findProjectRoot } from './lib/config.mjs';

const STATUSES = ['pass', 'fail', 'unverified', 'unverifiable'];
const PROOFS = ['browser', 'cli', 'test', 'review', 'none'];

export function validate(contract) {
  const errors = [];
  if (!contract.ticket?.id) errors.push('ticket.id is required');
  if (!Array.isArray(contract.requirements) || contract.requirements.length === 0) errors.push('requirements must be a non-empty array');
  const seen = new Set();
  for (const [i, r] of (contract.requirements || []).entries()) {
    const at = `requirements[${i}]`;
    if (!/^R\d+$/.test(r.id || '')) errors.push(`${at}.id must look like R1, R2…`);
    if (seen.has(r.id)) errors.push(`${at}.id ${r.id} is duplicated`);
    seen.add(r.id);
    if (!r.text || r.text.length < 8) errors.push(`${at}.text must state an observable behavior`);
    if (!r.source) errors.push(`${at}.source is required (description, comment <author/date>, linked ticket, implicit)`);
    if (!PROOFS.includes(r.verify)) errors.push(`${at}.verify must be one of ${PROOFS.join('|')}`);
    if (r.results && typeof r.results !== 'object') errors.push(`${at}.results must be an object keyed by step id`);
  }
  return errors;
}

// One status per requirement from what every step recorded: a single fail wins, all pass is pass.
function overallStatus(requirement) {
  if (requirement.dropped) return 'dropped';
  const statuses = Object.values(requirement.results || {}).map((x) => x.status);
  if (statuses.includes('fail')) return 'fail';
  if (statuses.length && statuses.every((s) => s === 'pass')) return 'pass';
  if (requirement.verify === 'none' || statuses.includes('unverifiable')) return 'unverifiable';
  return 'unverified';
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

function cmdCheck(runDir) {
  const { contract } = load(runDir);
  const errors = validate(contract);
  if (errors.length) fail(`contract invalid:\n- ${errors.join('\n- ')}`);
  process.stdout.write(`contract ok: ${contract.requirements.length} requirements\n`);
}

function cmdSet(runDir, id, status, opts) {
  if (!STATUSES.includes(status)) fail(`status must be one of ${STATUSES.join('|')}`);
  if (!opts.by) fail('--by <step id> is required');
  if (!opts.evidence && status !== 'unverified') fail('--evidence is required: what was observed, command output, request and status, file:line');

  const { file, contract } = load(runDir);
  const requirement = contract.requirements.find((r) => r.id === id);
  if (!requirement) fail(`unknown requirement ${id}`);
  requirement.results = requirement.results || {};
  requirement.results[opts.by] = { status, evidence: opts.evidence || '', at: new Date().toISOString() };
  save(file, contract);
  process.stdout.write(`${id} ${opts.by}=${status} (overall ${overallStatus(requirement)})\n`);
}

function cmdAmend(runDir, opts) {
  if (!opts.reason) fail('--reason is required');
  const { file, contract } = load(runDir);
  contract.history = contract.history || [];

  if (opts.add) {
    if (!opts.source) fail('--source is required when adding a requirement');
    const nextNumber = Math.max(0, ...contract.requirements.map((r) => Number(r.id.slice(1)))) + 1;
    const requirement = { id: `R${nextNumber}`, text: opts.add, source: opts.source, kind: opts.kind || 'explicit', verify: opts.verify || 'review', results: {} };
    contract.requirements.push(requirement);
    contract.history.push({ at: new Date().toISOString(), action: 'add', id: requirement.id, reason: opts.reason });
    process.stdout.write(`added ${requirement.id}\n`);
  } else if (opts.drop) {
    const requirement = contract.requirements.find((r) => r.id === opts.drop);
    if (!requirement) fail(`unknown requirement ${opts.drop}`);
    requirement.dropped = true;
    contract.history.push({ at: new Date().toISOString(), action: 'drop', id: requirement.id, reason: opts.reason });
    process.stdout.write(`dropped ${requirement.id}\n`);
  } else {
    fail('amend needs --add or --drop');
  }
  const errors = validate(contract);
  if (errors.length) fail(`amend would make the contract invalid:\n- ${errors.join('\n- ')}`);
  save(file, contract);
}

function cmdSummary(runDir) {
  const { contract } = load(runDir);
  const rows = contract.requirements.map((r) => ({ id: r.id, overall: overallStatus(r), verify: r.verify, text: r.text, results: r.results || {} }));
  const count = (status) => rows.filter((r) => r.overall === status).length;
  printJson({
    ticket: contract.ticket,
    totals: { pass: count('pass'), fail: count('fail'), unverified: count('unverified'), unverifiable: count('unverifiable'), dropped: count('dropped') },
    requirements: rows,
  });
}

// ---------------------------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------------------------

function load(runDir) {
  const file = join(resolve(findProjectRoot() || process.cwd(), runDir), 'contract.json');
  if (!existsSync(file)) fail(`no contract at ${file}`);
  return { file, contract: JSON.parse(readFileSync(file, 'utf8')) };
}

function save(file, contract) {
  writeFileSync(file, JSON.stringify(contract, null, 2) + '\n');
}

// ---------------------------------------------------------------------------------------------

const [command, ...rest] = process.argv.slice(2);
const { positional, opts } = parseArgs(rest);
const runDir = positional[0] || fail('missing <run_dir>');

switch (command) {
  case 'check': cmdCheck(runDir); break;
  case 'set': cmdSet(runDir, positional[1], positional[2], opts); break;
  case 'amend': cmdAmend(runDir, opts); break;
  case 'summary': cmdSummary(runDir); break;
  default: fail('usage: contract.mjs check|set|amend|summary <run_dir> …');
}
