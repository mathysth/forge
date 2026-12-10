#!/usr/bin/env node
// run.mjs: the conductor of a forge run.
//
// A run is one ticket (or merge request) going through one workflow. The /forge:run skill never
// decides on its own what comes next: it asks this script ("next"), executes the step it gets, then
// reports back ("done"). The script keeps the whole progress in <run_dir>/state.json, so a run can be
// stopped and resumed at any time, even from a new Claude Code session.
//
// Commands:
//   run.mjs start <ref> [--workflow <name>] [--base <branch>]
//       Create the run folder .forge/runs/<id>/<workflow>/ and its state, or find it again if it exists.
//   run.mjs next <run_dir>
//       Print the next step to execute, a stop for the user, or { done: true }.
//   run.mjs done <run_dir> <step_id> [--verdict pass|fail|blocked] [--report <file in run_dir>]
//                                    [--rule <n> --reason "<why>"]
//       Record that a step finished. A check gives its verdict; --rule says a special case applies.
//   run.mjs answered <run_dir>   The user's answers are in decisions.md: clear the questions stop.
//   run.mjs resume <run_dir>     The user said go on: clear a confirmation or special-case stop.
//   run.mjs switch <run_dir>     A special case says to change workflow: start that one.
//   run.mjs status <run_dir>     Where the run is, step by step.
//
// How a run moves forward:
//   - Each step is "pending", "done" or "skipped" (skipped from the start when it needs the running
//     app and the project has none).
//   - A step marked as a check (verdict) must write a report and answer pass, fail or blocked.
//   - A retry loop ties checks to a fix step. When the fix step is reached, it runs only if a check
//     failed and the loop has rounds left; afterwards every check of the loop runs again.
//   - After a step, the run can wait for the user ("awaiting"): questions to answer, a confirmation
//     the workflow asked for, a special case, or a switch to another workflow.
//
// Files in a run folder: state.json (owned by this script), reports/<step>.<n>.md, questions.md,
// decisions.md, answered/, plus what the steps write (ticket.json, contract.json, plan.md, final.md…).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fail, parseArgs, printJson } from './lib/cli.mjs';
import { findProjectRoot, loadConfig } from './lib/config.mjs';
import { learningEnabled, learningRoot, pendingRuns } from './lib/learn.mjs';
import { MAP_OFF, refreshMap } from './lib/map.mjs';
import { inputOf, pickWorkflow, ruleTargetErrors, validateWorkflow, workflowHome } from './lib/workflow.mjs';

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

function cmdStart(ref, base, workflowName) {
  const root = projectRoot();
  printJson(createRun(root, loadConfig(root), ref, base, workflowName));
}

function cmdNext(runDir) {
  const { path, state } = openRun(runDir);

  if (state.switched_to) return printJson(movedElsewhere(state, runDir));
  if (state.awaiting) return printJson({ stop: true, awaiting: state.awaiting, message: stopMessage(state.awaiting, runDir) });

  for (const step of state.steps) {
    if (step.status !== 'pending') continue;

    const loop = loopFixedBy(state, step.id);
    if (!loop) return printJson(nextStep(step, state, runDir));

    const failed = failedChecks(state, loop);
    if (failed.length > 0 && loop.round < loop.max) return printJson(nextFixStep(step, loop, failed, state, runDir));

    // Nothing to fix, or no round left: the fix step is skipped and the run goes on.
    step.status = 'skipped';
    step.history.push({ round: loop.round, skipped: failed.length === 0 ? 'all checks passed' : `max rounds (${loop.max}) reached` });
    writeState(path, state);
  }
  printJson({ done: true, run_dir: runDir, learn: learnHint() });
}

// A finished run is the moment to look for what keeps coming back across runs (forge:correct auto).
function learnHint() {
  const root = learningRoot();
  if (!root || !learningEnabled(root)) return undefined;
  const runs = pendingRuns(root);
  return runs.length ? { runs: runs.length, message: 'Run the learning pass: a fresh subagent with /forge:correct auto (see forge:run, End).' } : undefined;
}

function cmdDone(runDir, stepId, opts) {
  const { path, state } = openRun(runDir);
  if (state.awaiting) fail(`run is stopped (${state.awaiting.type}); clear the stop first`);
  const step = state.steps.find((s) => s.id === stepId);
  if (!step) fail(`unknown step "${stepId}"`);
  if (step.status !== 'pending') fail(`step "${stepId}" is ${step.status}, not pending`);

  const rule = specialCaseOf(step, opts);
  const missing = step.outputs.filter((o) => !existsSync(join(path, o)));
  if (missing.length) fail(`step ${stepId} declared outputs that do not exist yet: ${missing.join(', ')}`);

  step.runs += 1;
  if (step.verdict_required) recordVerdict(step, opts, path, runDir);
  step.status = 'done';
  step.history.push({ run: step.runs, verdict: step.verdict, report: step.report, at: now() });

  const loop = loopFixedBy(state, stepId);
  if (loop) restartLoop(state, loop, step);

  state.awaiting = stopAfter(step, rule, opts, path);
  if (rule) step.history.push({ rule: Number(opts.rule), reason: opts.reason, at: now() });
  writeState(path, state);
  printJson({ ok: true, step: stepId, stop: Boolean(state.awaiting), awaiting: state.awaiting, message: state.awaiting ? stopMessage(state.awaiting, runDir) : undefined });
}

function cmdAnswered(runDir) {
  const { path, state } = openRun(runDir);
  if (state.awaiting?.type !== 'questions') fail('run is not waiting on questions');
  if (!existsSync(join(path, 'decisions.md'))) fail('append the answers to decisions.md before clearing the stop');

  // Keep the questions that were answered, so the next step can write new ones.
  mkdirSync(join(path, 'answered'), { recursive: true });
  renameSync(join(path, 'questions.md'), join(path, 'answered', `${state.awaiting.step}-${Date.now()}.md`));

  const step = state.steps.find((s) => s.id === state.awaiting.step);
  state.awaiting = step?.stop === 'always' ? { type: 'confirm', step: step.id } : null;
  writeState(path, state);
  printJson({ ok: true, awaiting: state.awaiting });
}

function cmdResume(runDir) {
  const { path, state } = openRun(runDir);
  if (!['confirm', 'rule', 'switch'].includes(state.awaiting?.type)) fail('run is not waiting on a confirmation');
  // Going on after a special case means the user declined it: keep a trace.
  if (state.awaiting.type !== 'confirm') state.declined = [...(state.declined || []), { ...state.awaiting, at: now() }];
  state.awaiting = null;
  state.confirmed = [...(state.confirmed || []), { at: now() }];
  writeState(path, state);
  printJson({ ok: true });
}

function cmdSwitch(runDir) {
  const root = projectRoot();
  const { path, state } = openRun(runDir);
  if (state.awaiting?.type !== 'switch') fail('run is not waiting on a workflow switch');

  const config = loadConfig(root);
  const target = pickWorkflow(root, config, { name: state.awaiting.workflow });
  if (target.error) fail(`forge: ${target.error}`);

  // In another repository, the base branch is that repository's, and the ticket goes by its URL so
  // that "123" is not read as an issue of the other project.
  // A run that started from a description goes on with the ticket it created.
  const elsewhere = workflowHome(root, target.workflow) !== root;
  const created = inputOf(state.ticket_ref) === 'text';
  const ticket = (elsewhere || created) && existsSync(join(path, 'ticket.json')) ? JSON.parse(readFileSync(join(path, 'ticket.json'), 'utf8')) : {};
  const from = { project: root, workflow: state.workflow_id, run_dir: path, step: state.awaiting.step, if: state.awaiting.if, reason: state.awaiting.reason };
  const next = createRun(root, config, ticket.url || state.ticket_ref, elsewhere ? undefined : state.base, state.awaiting.workflow, from);

  state.switched_to = { project: next.project_root, workflow: next.workflow, run_dir: next.run_dir, at: now() };
  state.awaiting = null;
  writeState(path, state);
  printJson({ ok: true, ...next });
}

function cmdStatus(runDir) {
  const { state } = openRun(runDir);
  printJson({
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

// ---------------------------------------------------------------------------------------------
// Creating a run
// ---------------------------------------------------------------------------------------------

// `here` is the project the user is in. The run itself may live in another repository when the
// workflow has a "path" (e.g. the backend workflow of a frontend): there, the run folder, the worktree,
// the base branch and the checks are that repository's. `from` is set when a switch creates the run.
function createRun(here, hereConfig, ref, baseOption, workflowName, from = null) {
  const picked = pickWorkflow(here, hereConfig, { name: workflowName, ref });
  if (picked.error) fail(`forge: ${picked.error}`);
  const { name: workflowId, workflow } = picked;
  const errors = [...validateWorkflow(workflow), ...ruleTargetErrors(workflow, workflowId, here)];
  if (errors.length) fail(`forge: workflow "${workflowId}" is invalid:\n- ${errors.join('\n- ')}`);

  const root = workflowHome(here, workflow);
  const elsewhere = root !== here;
  const config = elsewhere ? loadConfig(root) : hereConfig;

  const id = runIdFromRef(ref);
  const path = resolve(root, config.paths.runs, id, workflowId);
  // Steps run inside the worktree or the other repository, so they need a path that works from there.
  const runDir = config.worktree?.enabled || elsewhere ? path : relative(root, path);

  if (existsSync(join(path, 'state.json'))) {
    const state = readState(path);
    return {
      run_dir: runDir, project_root: root, resumed: true, ticket_id: id, base: state.base, workflow: state.workflow_id,
      worktree: state.worktree ? { path: state.worktree, created: false } : undefined, awaiting: state.awaiting, switched_to: state.switched_to,
    };
  }

  mkdirSync(join(path, 'reports'), { recursive: true });
  const base = baseOption || config.branch.base;
  if (baseOption && !branchExists(root, baseOption)) fail(`forge: base branch "${baseOption}" not found locally or on origin (git fetch?)`);
  // A run from a description has no ticket yet, so no worktree: it gets one when it switches to the
  // workflow that works on the ticket it created.
  const fromText = inputOf(ref) === 'text';
  const worktree = config.worktree?.enabled && !fromText ? ensureWorktree(root, config, id, base) : null;

  // From a description, {input}, {ticket_ref} and {ticket_id} are filled at each step: the
  // description until a step creates the ticket, that ticket afterwards.
  const placeholders = { ...(fromText ? {} : { input: ref, ticket_ref: ref, ticket_id: id }), run_dir: runDir, base, project_root: worktree?.path || root };
  const state = {
    ticket_ref: ref,
    ticket_id: id,
    base,
    workflow_id: workflowId,
    workflow_name: workflow.name || workflowId,
    notes: workflow.notes || '',
    worktree: worktree?.path || null,
    switched_from: from,
    created_at: now(),
    awaiting: null,
    loops: (workflow.loops || []).map((l) => ({ id: l.id, checks: l.checks, fix: l.fix, max: l.max, round: 0 })),
    steps: workflow.steps.map((s) => initialStepState(s, placeholders, config)),
  };
  writeState(path, state);

  return {
    run_dir: runDir, project_root: root, resumed: false, ticket_id: id, base, workflow: workflowId,
    worktree: worktree ? { path: worktree.path, created: worktree.created, setup: worktree.created ? config.worktree.setup || '' : '' } : undefined,
    switched_from: from,
    steps: state.steps.map((s) => `${s.id}:${s.status}`),
  };
}

// A step as the workflow describes it, plus what the run tracks about it.
function initialStepState(step, placeholders, config) {
  return {
    id: step.id,
    skill: step.skill,
    args: fillPlaceholders(step.args, placeholders),
    // A model or an effort can only be set on a new agent: such a step leaves the session.
    context: step.model || step.effort ? 'fresh' : step.context || 'main',
    agent: step.agent || null,
    model: step.model || null,
    effort: step.effort || null,
    stop: step.stop || 'never',
    verdict_required: Boolean(step.verdict),
    outputs: step.outputs || [],
    notes: step.notes || '',
    map: step.map !== false,
    rules: (step.rules || []).map((r) => ({ if: r.if, then: r.then, workflow: r.workflow, ask: r.ask !== false })),
    status: canRun(step, config) ? 'pending' : 'skipped',
    verdict: null,
    report: null,
    runs: 0,
    history: [],
  };
}

// {failed_reports} stays as is: it is only known when a fix step is about to run.
function fillPlaceholders(template, values) {
  return String(template || '').replace(/\{(\w+)\}/g, (match, name) => (name in values ? values[name] : match));
}

// A step marked "when": "runtime" needs the running app; it is skipped in projects that have none.
function canRun(step, config) {
  if (step.when === 'runtime') return Boolean(config.runtime?.kind) && config.runtime.kind !== 'none';
  return true;
}

// The run id names the run folder: mr-<n> for a merge request, the key for Linear or Jira (ABC-12),
// the number for an issue, new-<first words> for a description, else the reference made safe for a
// folder name.
function runIdFromRef(ref) {
  const s = String(ref);
  if (inputOf(s) === 'text') return `new-${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')}`;
  const mergeRequest = s.match(/merge_requests\/(\d+)/)?.[1] || s.match(/^!(\d+)$/)?.[1] || s.match(/\/pull\/(\d+)/)?.[1];
  if (mergeRequest) return `mr-${mergeRequest}`;
  const key = s.match(/([A-Z][A-Z0-9]+-\d+)/)?.[1];
  if (key) return key;
  const number = s.match(/(?:issues|work_items)\/(\d+)/)?.[1] || s.match(/^#?(\d+)$/)?.[1];
  if (number) return number;
  return s.replace(/\.md$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'run';
}

function branchExists(root, name) {
  return [name, `origin/${name}`].some((ref) => gitSucceeds(root, ['rev-parse', '--verify', '--quiet', ref]));
}

// One worktree per ticket, detached at the base: the step that implements creates the branch in it,
// as it would in a normal checkout. Files listed in worktree.copy (.env…) come from the main checkout.
function ensureWorktree(root, config, id, base) {
  const path = resolve(root, config.worktree.dir || '.forge/worktrees', id);
  if (existsSync(path)) return { path, created: false };

  const ref = gitSucceeds(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${base}`]) ? base : `origin/${base}`;
  try {
    execFileSync('git', ['worktree', 'add', '--detach', path, ref], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (err) {
    fail(`forge: cannot create the worktree ${relative(root, path)} from ${ref}: ${String(err.stderr || err.message).trim()}`);
  }
  for (const file of config.worktree.copy || []) {
    if (!existsSync(join(root, file)) || existsSync(join(path, file))) continue;
    mkdirSync(dirname(join(path, file)), { recursive: true });
    copyFileSync(join(root, file), join(path, file));
  }
  return { path, created: true };
}

function gitSucceeds(cwd, args) {
  try {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Moving a run forward
// ---------------------------------------------------------------------------------------------

function loopFixedBy(state, stepId) {
  return state.loops.find((l) => l.fix === stepId);
}

function failedChecks(state, loop) {
  return state.steps.filter((s) => loop.checks.includes(s.id) && s.status !== 'skipped' && s.verdict === 'fail');
}

function nextStep(step, state, runDir) {
  const reportPath = step.verdict_required ? { report_path: `${runDir}/reports/${step.id}.${step.runs + 1}.md` } : {};
  return { stop: false, step: stepForAgent(step, '', state, runDir), ...reportPath };
}

function nextFixStep(step, loop, failed, state, runDir) {
  const reports = failed.map((s) => `${runDir}/${s.report}`);
  return {
    stop: false,
    step: stepForAgent(step, reports.join(' '), state, runDir),
    loop: { id: loop.id, round: loop.round + 1, max: loop.max },
    failed_checks: failed.map((s, i) => ({ id: s.id, report: reports[i] })),
    // The previous fix did not get these checks green: more of the same approach rarely does.
    ...(loop.round > 0 ? { retry: `Round ${loop.round} did not fix it. Before changing code, write in progress.md the premise the previous fix relied on, test it against the code or by running it, and change approach if it is wrong.` } : {}),
  };
}

// What the agent needs to execute a step: the run's bookkeeping is left out, the workflow's notes
// come before the step's own, and the special cases are numbered for "done --rule <n>". With the
// code map on (the default), the map is refreshed here, so any skill gets it without asking for it.
function stepForAgent(step, failedReports, state, runDir) {
  const { history, runs, status, verdict, report, notes, rules, map, ...rest } = step;
  const allNotes = [state.notes, notes].filter((n) => n && n.trim()).join('\n\n');
  return {
    ...rest,
    map: map === false ? MAP_OFF : codeMap(state.worktree || projectRoot()),
    args: fillPlaceholders(rest.args, { failed_reports: failedReports, ...ticketPlaceholders(state, runDir) }).trim(),
    ...(allNotes ? { notes: allNotes } : {}),
    ...(rules?.length ? { rules: rules.map((r, n) => ({ n, if: r.if, then: r.then === 'switch' ? `switch to workflow ${r.workflow}` : 'stop and tell the user' })) } : {}),
  };
}

// Only a run from a description has these left to fill: the ticket once a step created it.
function ticketPlaceholders(state, runDir) {
  if (inputOf(state.ticket_ref) !== 'text') return {};
  const file = join(resolve(projectRoot(), runDir), 'ticket.json');
  const ticket = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (!ticket) return { input: state.ticket_ref, ticket_ref: state.ticket_ref, ticket_id: state.ticket_id };
  const ref = ticket.url || ticket.ref || ticket.id;
  return { input: ref, ticket_ref: ref, ticket_id: String(ticket.id) };
}

// Refreshing the map can take minutes on a large repository; a failure leaves the step without the
// map rather than stopping the run.
function codeMap(dir) {
  try {
    return refreshMap(dir);
  } catch (err) {
    return `No code map: refreshing it failed (${String(err.message).split('\n')[0]}). Find code with grep and an Explore subagent.`;
  }
}

// The special case named by --rule, checked before anything is recorded.
function specialCaseOf(step, opts) {
  if (opts.rule === undefined) return null;
  const rule = (step.rules || [])[Number(opts.rule)];
  if (!rule) fail(`step ${step.id} has no rule ${opts.rule}`);
  if (!String(opts.reason || '').trim()) fail('--rule needs --reason "<what you saw that makes it apply>"');
  return rule;
}

function recordVerdict(step, opts, path, runDir) {
  if (!['pass', 'fail', 'blocked'].includes(opts.verdict)) fail(`step ${step.id} needs --verdict pass|fail|blocked`);
  const report = opts.report || `reports/${step.id}.${step.runs}.md`;
  if (!existsSync(join(path, report))) {
    step.runs -= 1;
    fail(`step ${step.id} must write its report first: ${runDir}/${report}`);
  }
  step.verdict = opts.verdict;
  step.report = report;
}

// After a fix, every check of the loop runs again (a fix can break what passed), then the fix step
// waits to be reached again.
function restartLoop(state, loop, fixStep) {
  loop.round += 1;
  for (const s of state.steps) {
    if (loop.checks.includes(s.id) && s.status !== 'skipped') {
      s.status = 'pending';
      s.verdict = null;
      s.report = null;
    }
  }
  fixStep.status = 'pending';
}

// What the run waits for after a step: a special case first, then questions the step wrote, then
// the confirmation the workflow asks for. null: no stop.
function stopAfter(step, rule, opts, path) {
  if (rule) {
    const why = { step: step.id, if: rule.if, reason: opts.reason };
    return rule.then === 'switch' ? { type: 'switch', workflow: rule.workflow, ask: rule.ask !== false, ...why } : { type: 'rule', ...why };
  }
  if (existsSync(join(path, 'questions.md')) && step.stop !== 'never') return { type: 'questions', step: step.id };
  if (step.stop === 'always') return { type: 'confirm', step: step.id };
  return null;
}

// ---------------------------------------------------------------------------------------------
// What the agent is told to do at a stop
// ---------------------------------------------------------------------------------------------

function stopMessage(awaiting, runDir) {
  switch (awaiting.type) {
    case 'questions':
      return `Ask the user the questions in ${runDir}/questions.md, append their answers verbatim to ${runDir}/decisions.md, then run: run.mjs answered ${runDir}`;
    case 'switch':
      return switchMessage(awaiting, runDir);
    case 'rule':
      return `Rule of step "${awaiting.step}": "${awaiting.if}" (${awaiting.reason}). Tell the user and wait. Run "run.mjs resume ${runDir}" only after they explicitly say to go on.`;
    default: {
      const result = awaiting.step && existsSync(join(resolve(projectRoot(), runDir), 'final.md')) ? ` (${runDir}/final.md)` : '';
      return `Step "${awaiting.step}" asks for a stop. Show the user its result${result} and wait. Run "run.mjs resume ${runDir}" only after they explicitly say to go on.`;
    }
  }
}

function switchMessage(awaiting, runDir) {
  const why = `Rule of step "${awaiting.step}": "${awaiting.if}" (${awaiting.reason}).`;
  const target = `the workflow "${awaiting.workflow}"`;
  const thenContinue = `continue with the run_dir it returns (if its project_root is another repository, cd into its worktree, or its project_root if none, and run its setup if the worktree was created)`;
  if (awaiting.ask) {
    return `${why} Ask the user whether to switch to ${target}. Yes: run "run.mjs switch ${runDir}" and ${thenContinue}. No: run "run.mjs resume ${runDir}" and go on with this workflow.`;
  }
  return `${why} Tell the user in one line that you switch to ${target}, run "run.mjs switch ${runDir}" and ${thenContinue}.`;
}

function movedElsewhere(state, runDir) {
  const to = state.switched_to;
  const otherProject = to.project && to.project !== projectRoot() ? `, from the project ${to.project}` : '';
  return { done: true, run_dir: runDir, switched_to: to, message: `This run moved to the workflow "${to.workflow}": continue with ${to.run_dir}${otherProject}.` };
}

// ---------------------------------------------------------------------------------------------
// State on disk
// ---------------------------------------------------------------------------------------------

function projectRoot() {
  const root = findProjectRoot();
  if (!root) fail('forge: no .forge/config.json found. Run /forge:init first.');
  return root;
}

// runDir is the folder as the agent gives it (often relative to the project); path is absolute.
function openRun(runDir) {
  const path = resolve(projectRoot(), runDir);
  return { path, state: readState(path) };
}

function readState(path) {
  const file = join(path, 'state.json');
  if (!existsSync(file)) fail(`no run state at ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeState(path, state) {
  state.updated_at = now();
  writeFileSync(join(path, 'state.json'), JSON.stringify(state, null, 2) + '\n');
}

// ---------------------------------------------------------------------------------------------

const [command, ...rest] = process.argv.slice(2);
const { positional, opts } = parseArgs(rest);
const need = (value, usage) => value || fail(`usage: run.mjs ${usage}`);

switch (command) {
  case 'start': cmdStart(need(positional[0], 'start <ref> [--workflow <name>] [--base <branch>]'), opts.base, opts.workflow); break;
  case 'next': cmdNext(need(positional[0], 'next <run_dir>')); break;
  case 'done': cmdDone(need(positional[0], 'done <run_dir> <step_id>'), need(positional[1], 'done <run_dir> <step_id>'), opts); break;
  case 'answered': cmdAnswered(need(positional[0], 'answered <run_dir>')); break;
  case 'resume': cmdResume(need(positional[0], 'resume <run_dir>')); break;
  case 'switch': cmdSwitch(need(positional[0], 'switch <run_dir>')); break;
  case 'status': cmdStatus(need(positional[0], 'status <run_dir>')); break;
  default: fail('usage: run.mjs start|next|done|answered|resume|switch|status');
}
