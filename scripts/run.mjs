#!/usr/bin/env node
// Run state machine. The orchestrator skill never decides the order itself: it asks this script.
//   run.mjs start <ref> [--workflow <name>] [--base <branch>]
//                                     create or resume .forge/runs/<id>/<workflow>/ (a ticket or a merge request)
//   run.mjs next <run_dir>            print the next step to execute, a stop, or {done:true}
//   run.mjs done <run_dir> <step_id> [--verdict pass|fail|blocked] [--report <path in run_dir>]
//                                     [--rule <n> --reason "<why>"]   one of the step's rules applies
//   run.mjs switch <run_dir>          start the workflow a rule switches to, on the same input and base
//   run.mjs answered <run_dir>        clear a questions stop once the answers are in decisions.md
//   run.mjs resume <run_dir>          clear an "always" stop after the user said go on
//   run.mjs status <run_dir>
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { findProjectRoot, loadConfig } from './lib/config.mjs';
import { pickWorkflow, ruleTargetErrors, validateWorkflow, workflowHome } from './lib/workflow.mjs';

function fail(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

function out(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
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

function branchExists(root, name) {
  return [name, `origin/${name}`].some((r) => {
    try { execFileSync('git', ['rev-parse', '--verify', '--quiet', r], { cwd: root, stdio: 'ignore' }); return true; } catch { return false; }
  });
}

// One worktree per ticket, detached at the base: the step that implements creates the branch in it,
// like it would in a normal checkout. Files listed in worktree.copy (.env…) come from the main checkout.
function ensureWorktree(root, config, id, base) {
  const path = resolve(root, config.worktree.dir || '.forge/worktrees', id);
  if (existsSync(path)) return { path, created: false };
  let ref = base;
  try { execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${base}`], { cwd: root, stdio: 'ignore' }); } catch { ref = `origin/${base}`; }
  try {
    execFileSync('git', ['worktree', 'add', '--detach', path, ref], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (err) {
    fail(`forge: cannot create the worktree ${relative(root, path)} from ${ref}: ${String(err.stderr || err.message).trim()}`);
  }
  for (const f of config.worktree.copy || []) {
    if (!existsSync(join(root, f)) || existsSync(join(path, f))) continue;
    mkdirSync(dirname(join(path, f)), { recursive: true });
    copyFileSync(join(root, f), join(path, f));
  }
  return { path, created: true };
}

function runIdFromRef(ref) {
  const s = String(ref);
  const mr = s.match(/merge_requests\/(\d+)/)?.[1] || s.match(/^!(\d+)$/)?.[1] || s.match(/\/pull\/(\d+)/)?.[1];
  if (mr) return `mr-${mr}`;
  const key = s.match(/([A-Z][A-Z0-9]+-\d+)/)?.[1];
  if (key) return key;
  const num = s.match(/(?:issues|work_items)\/(\d+)/)?.[1] || s.match(/^#?(\d+)$/)?.[1];
  if (num) return num;
  return s.replace(/\.md$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'run';
}

function projectRoot() {
  const root = findProjectRoot();
  if (!root) fail('forge: no .forge/config.json found. Run /forge:init first.');
  return root;
}

function readState(runDir) {
  const p = join(runDir, 'state.json');
  if (!existsSync(p)) fail(`no run state at ${p}`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

function writeState(runDir, state) {
  state.updated_at = new Date().toISOString();
  writeFileSync(join(runDir, 'state.json'), JSON.stringify(state, null, 2) + '\n');
}

function expand(template, vars) {
  return String(template || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

function applies(step, config) {
  if (!step.when || step.when === 'always') return true;
  if (step.when === 'runtime') return Boolean(config.runtime?.kind) && config.runtime.kind !== 'none';
  return true;
}

function loopOfFix(state, stepId) {
  return state.loops.find((l) => l.fix === stepId);
}

function stopMessage(awaiting, runDir) {
  if (awaiting.type === 'questions') {
    return `Ask the user the questions in ${runDir}/questions.md, append their answers verbatim to ${runDir}/decisions.md, then run: run.mjs answered ${runDir}`;
  }
  if (awaiting.type === 'switch') {
    const why = `Rule of step "${awaiting.step}": "${awaiting.if}" (${awaiting.reason}).`;
    const target = `the workflow "${awaiting.workflow}"`;
    return awaiting.ask
      ? `${why} Ask the user whether to switch to ${target}. Yes: run "run.mjs switch ${runDir}" and continue with the run_dir it returns (if its project_root is another repository, cd into its worktree, or its project_root if none, and run its setup if the worktree was created). No: run "run.mjs resume ${runDir}" and go on with this workflow.`
      : `${why} Tell the user in one line that you switch to ${target}, run "run.mjs switch ${runDir}" and continue with the run_dir it returns (if its project_root is another repository, cd into its worktree, or its project_root if none, and run its setup if the worktree was created).`;
  }
  if (awaiting.type === 'rule') {
    return `Rule of step "${awaiting.step}": "${awaiting.if}" (${awaiting.reason}). Tell the user and wait. Run "run.mjs resume ${runDir}" only after they explicitly say to go on.`;
  }
  return `Step "${awaiting.step}" asks for a stop. Show the user its result${awaiting.step && existsSync(join(runDir, 'final.md')) ? ` (${runDir}/final.md)` : ''} and wait. Run "run.mjs resume ${runDir}" only after they explicitly say to go on.`;
}

function cmdStart(ref, baseOpt, workflowOpt) {
  const root = projectRoot();
  out(createRun(root, loadConfig(root), ref, baseOpt, workflowOpt));
}

function createRun(here, hereConfig, ref, baseOpt, workflowOpt, from = null) {
  const picked = pickWorkflow(here, hereConfig, { name: workflowOpt, ref });
  if (picked.error) fail(`forge: ${picked.error}`);
  const { name: workflowId, workflow } = picked;
  const errors = [...validateWorkflow(workflow), ...ruleTargetErrors(workflow, workflowId, here)];
  if (errors.length) fail(`forge: workflow "${workflowId}" is invalid:\n- ${errors.join('\n- ')}`);
  // A workflow with a "folder" works on another repository: the run, the worktree, the base branch and
  // the checks are that repository's. The run keeps its own copy of the steps, so it needs nothing else.
  const root = workflowHome(here, workflow);
  const elsewhere = root !== here;
  const config = elsewhere ? loadConfig(root) : hereConfig;

  const id = runIdFromRef(ref);
  const runDirAbs = resolve(root, config.paths.runs, id, workflowId);
  // Steps run inside the worktree, so they need a path that works from there.
  const runDir = config.worktree?.enabled || elsewhere ? runDirAbs : relative(root, runDirAbs);

  if (existsSync(join(runDirAbs, 'state.json'))) {
    const state = readState(runDirAbs);
    return { run_dir: runDir, project_root: root, resumed: true, ticket_id: id, base: state.base, workflow: state.workflow_id, worktree: state.worktree ? { path: state.worktree, created: false } : undefined, awaiting: state.awaiting, switched_to: state.switched_to };
  }

  mkdirSync(join(runDirAbs, 'reports'), { recursive: true });
  const base = baseOpt || config.branch.base;
  if (baseOpt && !branchExists(root, baseOpt)) fail(`forge: base branch "${baseOpt}" not found locally or on origin (git fetch?)`);
  const worktree = config.worktree?.enabled ? ensureWorktree(root, config, id, base) : null;
  const vars = { input: ref, ticket_ref: ref, ticket_id: id, run_dir: runDir, base, project_root: worktree?.path || root };
  const state = {
    ticket_ref: ref,
    ticket_id: id,
    base,
    workflow_id: workflowId,
    workflow_name: workflow.name || workflowId,
    notes: workflow.notes || '',
    worktree: worktree?.path || null,
    switched_from: from,
    created_at: new Date().toISOString(),
    awaiting: null,
    loops: (workflow.loops || []).map((l) => ({ id: l.id, checks: l.checks, fix: l.fix, max: l.max, round: 0 })),
    steps: workflow.steps.map((s) => ({
      id: s.id,
      skill: s.skill,
      args: expand(s.args, vars),
      context: s.context || 'main',
      agent: s.agent || null,
      stop: s.stop || 'never',
      verdict_required: Boolean(s.verdict),
      outputs: s.outputs || [],
      notes: s.notes || '',
      rules: (s.rules || []).map((r) => ({ if: r.if, then: r.then, workflow: r.workflow, ask: r.ask !== false })),
      status: applies(s, config) ? 'pending' : 'skipped',
      verdict: null,
      report: null,
      runs: 0,
      history: [],
    })),
  };
  writeState(runDirAbs, state);
  const wt = worktree ? { path: worktree.path, created: worktree.created, setup: worktree.created ? config.worktree.setup || '' : '' } : undefined;
  return { run_dir: runDir, project_root: root, resumed: false, ticket_id: id, base, workflow: workflowId, worktree: wt, switched_from: from, steps: state.steps.map((s) => `${s.id}:${s.status}`) };
}

function cmdNext(runDirArg) {
  const runDir = resolve(projectRoot(), runDirArg);
  const state = readState(runDir);
  if (state.switched_to) {
    out({ done: true, run_dir: runDirArg, switched_to: state.switched_to, message: `This run moved to the workflow "${state.switched_to.workflow}": continue with ${state.switched_to.run_dir}${state.switched_to.project && state.switched_to.project !== projectRoot() ? `, from the project ${state.switched_to.project}` : ''}.` });
    return;
  }
  if (state.awaiting) {
    out({ stop: true, awaiting: state.awaiting, message: stopMessage(state.awaiting, runDirArg) });
    return;
  }
  for (const step of state.steps) {
    if (step.status !== 'pending') continue;
    const loop = loopOfFix(state, step.id);
    if (loop) {
      const checks = state.steps.filter((s) => loop.checks.includes(s.id) && s.status !== 'skipped');
      const failed = checks.filter((s) => s.verdict === 'fail');
      if (failed.length === 0 || loop.round >= loop.max) {
        step.status = 'skipped';
        step.history.push({ round: loop.round, skipped: failed.length === 0 ? 'all checks passed' : `max rounds (${loop.max}) reached` });
        writeState(runDir, state);
        continue;
      }
      const reports = failed.map((s) => `${runDirArg}/${s.report}`);
      out({ stop: false, step: publicStep(step, reports.join(' '), state.notes), loop: { id: loop.id, round: loop.round + 1, max: loop.max }, failed_checks: failed.map((s, i) => ({ id: s.id, report: reports[i] })) });
      return;
    }
    const extra = step.verdict_required ? { report_path: `${runDirArg}/reports/${step.id}.${step.runs + 1}.md` } : {};
    out({ stop: false, step: publicStep(step, '', state.notes), ...extra });
    return;
  }
  out({ done: true, run_dir: runDirArg });
}

// {failed_reports} is only known when a loop's fix step is about to run.
function publicStep(step, failedReports = '', workflowNotes = '') {
  const { history, runs, status, verdict, report, notes, rules, ...rest } = step;
  const all = [workflowNotes, notes].filter((n) => n && n.trim()).join('\n\n');
  return {
    ...rest,
    args: String(rest.args || '').replace(/\{failed_reports\}/g, failedReports).trim(),
    ...(all ? { notes: all } : {}),
    ...(rules?.length ? { rules: rules.map((r, n) => ({ n, if: r.if, then: r.then === 'switch' ? `switch to workflow ${r.workflow}` : 'stop and tell the user' })) } : {}),
  };
}

function cmdDone(runDirArg, stepId, opts) {
  const runDir = resolve(projectRoot(), runDirArg);
  const state = readState(runDir);
  if (state.awaiting) fail(`run is stopped (${state.awaiting.type}); clear the stop first`);
  const step = state.steps.find((s) => s.id === stepId);
  if (!step) fail(`unknown step "${stepId}"`);
  if (step.status !== 'pending') fail(`step "${stepId}" is ${step.status}, not pending`);

  const rule = opts.rule === undefined ? null : (step.rules || [])[Number(opts.rule)];
  if (opts.rule !== undefined && !rule) fail(`step ${stepId} has no rule ${opts.rule}`);
  if (rule && !String(opts.reason || '').trim()) fail('--rule needs --reason "<what you saw that makes it apply>"');

  const missing = step.outputs.filter((o) => !existsSync(join(runDir, o)));
  if (missing.length) fail(`step ${stepId} declared outputs that do not exist yet: ${missing.join(', ')}`);

  step.runs += 1;
  if (step.verdict_required) {
    if (!['pass', 'fail', 'blocked'].includes(opts.verdict)) fail(`step ${stepId} needs --verdict pass|fail|blocked`);
    const report = opts.report || `reports/${step.id}.${step.runs}.md`;
    if (!existsSync(join(runDir, report))) {
      step.runs -= 1;
      fail(`step ${stepId} must write its report first: ${runDirArg}/${report}`);
    }
    step.verdict = opts.verdict;
    step.report = report;
  }
  step.status = 'done';
  step.history.push({ run: step.runs, verdict: step.verdict, report: step.report, at: new Date().toISOString() });

  const loop = loopOfFix(state, stepId);
  if (loop) {
    loop.round += 1;
    for (const s of state.steps) {
      if (loop.checks.includes(s.id) && s.status !== 'skipped') {
        s.status = 'pending';
        s.verdict = null;
        s.report = null;
      }
    }
    step.status = 'pending';
  }

  if (rule) {
    const base = { step: stepId, if: rule.if, reason: opts.reason };
    state.awaiting = rule.then === 'switch' ? { type: 'switch', workflow: rule.workflow, ask: rule.ask !== false, ...base } : { type: 'rule', ...base };
    step.history.push({ rule: Number(opts.rule), reason: opts.reason, at: new Date().toISOString() });
  } else if (existsSync(join(runDir, 'questions.md')) && step.stop !== 'never') {
    state.awaiting = { type: 'questions', step: stepId };
  } else if (step.stop === 'always') {
    state.awaiting = { type: 'confirm', step: stepId };
  }
  writeState(runDir, state);
  out({ ok: true, step: stepId, stop: Boolean(state.awaiting), awaiting: state.awaiting, message: state.awaiting ? stopMessage(state.awaiting, runDirArg) : undefined });
}

function cmdAnswered(runDirArg) {
  const runDir = resolve(projectRoot(), runDirArg);
  const state = readState(runDir);
  if (state.awaiting?.type !== 'questions') fail('run is not waiting on questions');
  if (!existsSync(join(runDir, 'decisions.md'))) fail('append the answers to decisions.md before clearing the stop');
  mkdirSync(join(runDir, 'answered'), { recursive: true });
  renameSync(join(runDir, 'questions.md'), join(runDir, 'answered', `${state.awaiting.step}-${Date.now()}.md`));
  const step = state.steps.find((s) => s.id === state.awaiting.step);
  state.awaiting = step?.stop === 'always' ? { type: 'confirm', step: step.id } : null;
  writeState(runDir, state);
  out({ ok: true, awaiting: state.awaiting });
}

function cmdResume(runDirArg) {
  const runDir = resolve(projectRoot(), runDirArg);
  const state = readState(runDir);
  if (!['confirm', 'rule', 'switch'].includes(state.awaiting?.type)) fail('run is not waiting on a confirmation');
  if (state.awaiting.type !== 'confirm') state.declined = [...(state.declined || []), { ...state.awaiting, at: new Date().toISOString() }];
  state.awaiting = null;
  state.confirmed = [...(state.confirmed || []), { at: new Date().toISOString() }];
  writeState(runDir, state);
  out({ ok: true });
}

function cmdSwitch(runDirArg) {
  const root = projectRoot();
  const runDir = resolve(root, runDirArg);
  const state = readState(runDir);
  if (state.awaiting?.type !== 'switch') fail('run is not waiting on a workflow switch');
  const from = { project: root, workflow: state.workflow_id, run_dir: runDir, step: state.awaiting.step, if: state.awaiting.if, reason: state.awaiting.reason };
  const config = loadConfig(root);
  const target = pickWorkflow(root, config, { name: state.awaiting.workflow });
  if (target.error) fail(`forge: ${target.error}`);
  // In another repository, the base is that repository's, and the ticket goes by its URL so that "123"
  // is not read as an issue of the other project.
  const elsewhere = workflowHome(root, target.workflow) !== root;
  const ticket = elsewhere && existsSync(join(runDir, 'ticket.json')) ? JSON.parse(readFileSync(join(runDir, 'ticket.json'), 'utf8')) : {};
  const next = createRun(root, config, ticket.url || state.ticket_ref, elsewhere ? undefined : state.base, state.awaiting.workflow, from);
  state.switched_to = { project: next.project_root, workflow: next.workflow, run_dir: next.run_dir, at: new Date().toISOString() };
  state.awaiting = null;
  writeState(runDir, state);
  out({ ok: true, ...next });
}

function cmdStatus(runDirArg) {
  const state = readState(resolve(projectRoot(), runDirArg));
  out({
    ticket: state.ticket_id,
    base: state.base,
    worktree: state.worktree || undefined,
    workflow: state.workflow_id || state.workflow_name,
    awaiting: state.awaiting,
    switched_from: state.switched_from || undefined,
    switched_to: state.switched_to || undefined,
    loops: state.loops.map((l) => `${l.id}: ${l.round}/${l.max}`),
    steps: state.steps.map((s) => ({ id: s.id, skill: s.skill, status: s.status, runs: s.runs, verdict: s.verdict, report: s.report })),
  });
}

const [cmd, ...rest] = process.argv.slice(2);
const { positional, opts } = parseOpts(rest);
const need = (v, usage) => v || fail(`usage: run.mjs ${usage}`);
switch (cmd) {
  case 'start': cmdStart(need(positional[0], 'start <ref> [--workflow <name>] [--base <branch>]'), opts.base, opts.workflow); break;
  case 'next': cmdNext(need(positional[0], 'next <run_dir>')); break;
  case 'done': cmdDone(need(positional[0], 'done <run_dir> <step_id>'), need(positional[1], 'done <run_dir> <step_id>'), opts); break;
  case 'answered': cmdAnswered(need(positional[0], 'answered <run_dir>')); break;
  case 'resume': cmdResume(need(positional[0], 'resume <run_dir>')); break;
  case 'switch': cmdSwitch(need(positional[0], 'switch <run_dir>')); break;
  case 'status': cmdStatus(need(positional[0], 'status <run_dir>')); break;
  default: fail('usage: run.mjs start|next|done|answered|resume|switch|status');
}
