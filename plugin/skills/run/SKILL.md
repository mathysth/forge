---
name: run
description: Drive a ticket or a merge request through one of the workflows the project defined in .forge/workflows/, step by step, in the order the run script gives, stopping only where the workflow says. Use when the user says "forge <ticket>", "run the workflow on <ticket>", "take ticket <id> end to end", gives a ticket and wants it handled autonomously, gives a merge request with review feedback to process, gives a description for a workflow that creates the ticket, or wants to resume or check a forge run.
argument-hint: "<ticket ref: #123 | ABC-123 | URL | file> | <merge request: !123 | URL> | \"<description in words>\" [--workflow <name>] [--base <branch>] | status <ref>"
---

# forge:run — orchestrate one ticket

You are the orchestrator. You do not plan, code or evaluate yourself: you execute the steps the
project's workflow declares, in the order `run.mjs` gives you, and you stop only where it tells you to.
The workflow belongs to the user; never add, drop, reorder or substitute steps.

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root). Scripts are `node $FORGE/scripts/<name>.mjs`,
run from the project root.

## Start or resume

1. `node $FORGE/scripts/run.mjs start <ref> [--workflow <name>] [--base <branch>]` → `run_dir`, `workflow`,
   `base`, `resumed`, `awaiting`. A description is passed in quotes, as one argument.
   - Workflow: a project can have several (`node $FORGE/scripts/workflow.mjs list`). Pass `--workflow`
     when the user names one or describes a situation one of them is for (e.g. "a colleague left
     comments on my MR" → the merge-request workflow). Otherwise the script picks: the only workflow
     fitting the input (merge request link or `!123` vs ticket), else the project default. If it
     answers that several fit, show the names and descriptions and ask which one.
   - Base branch: pass `--base` when the user gave one, or when the current branch is not
     `branch.base` and the user says the ticket starts from it (release or hotfix branch). Otherwise the
     configured `branch.base` is used. If the ticket text names a target branch different from the
     run's base, stop after intake and ask which one to use.
   - `project_root` different from the current project: the workflow runs in another repository (its
     `path`). Work from there (its worktree if any, as below), not from here.
   - No `.forge/config.json`: tell the user to run `/forge:init`. No workflow: tell them to create one
     with `/forge:workflow` or the web editor. Invalid workflow: show the errors. Then stop.
   - `status <ref>` argument: run `start` with the same ref and workflow to get the `run_dir` (it resumes,
     it does not restart), then `run.mjs status <run_dir>`, report it, nothing else.
2. Worktree: if `start` returned `worktree`, the ticket is worked on in that separate checkout and
   the user's main checkout must stay untouched. `cd` into `worktree.path` before the first step and
   run every command, edit every file and invoke every step from there. If `worktree.created` is true
   and `worktree.setup` is not empty, run it there first (it installs dependencies; allow it several
   minutes). Tell fresh subagents to work only inside that path. `run_dir` is then absolute.
3. Read `project.report_language` in `.forge/config.json`: every message to the user is in that
   language. Code, identifiers and commit messages stay in English.

## Loop

Repeat until `run.mjs next` returns `done: true` or `stop: true`:

1. `node $FORGE/scripts/run.mjs next <run_dir>` (allow it up to 10 minutes: it refreshes the code map first, usually in seconds) → `step` (`id`, `skill`, `args`, `context`, `agent`,
   `model`, `effort`, `verdict_required`, `outputs`, `map`, and when set `notes` and `rules`), plus `report_path` for verdict
   steps, and `loop` + `failed_checks` when the step is a loop's fix step (plus `retry` when a
   previous round did not fix them: pass it on). `done: true` with
   `switched_to` means the run moved to another workflow: continue with its `run_dir`.
2. Execute it:
   - `context: "main"`: invoke the skill with the Skill tool, `skill` and `args` exactly as given. For a
     fix step, tell the skill which reports failed (`failed_checks`) if its arguments do not already
     point to them. `step.notes` are the user's instructions for this step: follow them while
     executing the skill; they win over the skill's defaults when they conflict. `step.map` says
     whether to use the Graphify code map and how (run.mjs already refreshed it): apply it to the
     whole step, even when the skill says otherwise about the map.
   - `context: "fresh"`: spawn one foreground subagent with the Agent tool. `subagent_type` is
     `step.agent` if set, otherwise `forge:evaluator` for verdict steps and `general-purpose` for
     others. When `step.model` is set, pass it as the Agent tool's `model`; when `step.effort` is set,
     pass it as its `effort`: the user chose them in the workflow. Left unset, pass neither. Give it
     only the prompt below: never your reasoning, the implementation history or your opinion of the
     code.
3. Special cases: if the step has `rules`, decide from what the step actually produced (its result,
   report, the ticket) whether one of the `if` situations is true. Be literal: a rule applies only
   when the evidence clearly shows it, never on a guess. If one applies, add
   `--rule <n> --reason "<what you saw, one sentence>"` to the `done` call below (first matching rule
   only).
4. Record it: `node $FORGE/scripts/run.mjs done <run_dir> <step id>`, adding
   `--verdict pass|fail|blocked --report <path relative to run_dir>` for verdict steps.
   The script refuses if declared outputs or the report are missing: produce them, never work around it.
5. If the answer has `stop: true`, handle the stop.

Fresh-context prompt:

```
You are running step "<step id>" of forge run <run_dir>.
[worktree] Work only inside <worktree path>: it is the checkout of this ticket.
Invoke the skill `<skill>` with arguments `<args>` and follow it completely.
[notes] The user's instructions for this step, which win over the skill's defaults: <notes>
Code map, which wins over what the skill says about it: <map>
[retry] <retry>
[rules] Then say whether one of these situations is clearly true, with one sentence of evidence:
<n>. <if>   (one line per rule)
[verdict steps] Then make sure <report_path> exists and starts with `verdict: pass|fail|blocked`,
followed by findings with evidence (command and output, request and status, or file:line).
If <run_dir>/contract.json exists, record per-requirement results with
contract.mjs set <run_dir> <R-id> <status> --by <step id> --evidence "...".
Do not modify source code. Reply with the verdict line and the report path only
[other steps] Everything this step needs is in <run_dir> (ticket, plan, progress.md, reports): read
it first. Reply with what you did in a few lines and the files you changed
[rules] plus "rule: <n> — <evidence>" or "rule: none".
```

A step that is not a check runs in a fresh agent when the workflow gives it a `model` or an `effort`
(`run.mjs` then returns `context: "fresh"`): it does the work, so it may edit code.

If a skill does not write the report itself, the subagent writes it from the skill's result. That is
what lets any skill be used as a check.

## End

When `next` returns `done: true` with `learn`, other runs or this one left traces not read yet. Spawn
one foreground `general-purpose` subagent with only this prompt: "Invoke the forge:correct skill with
the argument `auto`, from <project root or worktree path>." Relay its answer to the user unchanged
when it wrote or proposed something; say nothing when it answers "nothing new". The user turns this
off with `learn.auto: false` in `.forge/config.json`, and can run `/forge:correct` by hand any time.

## Stops

- `awaiting.type = "questions"`: read `<run_dir>/questions.md`, ask the user (AskUserQuestion for
  short choices), append their answers verbatim to `<run_dir>/decisions.md`, run
  `run.mjs answered <run_dir>`, continue.
- `awaiting.type = "switch"`: a special case says to move to another workflow. With `ask: true`,
  tell the user the situation and the evidence, and ask whether to switch. Yes: run
  `run.mjs switch <run_dir>`, then continue the loop with the `run_dir` it returns (same input, same
  base). No: `run.mjs resume <run_dir>` and go on. With `ask: false`, tell the user in one line and
  run `run.mjs switch <run_dir>` straight away. When the target workflow runs in another repository
  (its `path`, e.g. the backend of a frontend), the switch returns that repository's `project_root`,
  base and `worktree`: `cd` into the worktree (or `project_root`), run its `setup` if `created`, as in Start,
  then go on from there; `run.mjs` finds the project from the working directory. Leave the first
  project's worktree as it is and mention both paths at the end.
- `awaiting.type = "rule"`: a special case says to stop. Tell the user the situation and the
  evidence, and wait. `run.mjs resume <run_dir>` only after they explicitly say to go on.
- `awaiting.type = "confirm"`: summarise what the step produced in a few lines (for a report step, the
  verdict and open items of `final.md`) and stop. Run `run.mjs resume <run_dir>` only after the user
  explicitly says to go on in this conversation. If a later step commits or pushes (`forge:ship`), say
  so in the summary: the commit message, the branch, and whether a merge request will be opened. The
  user's go is then their request to commit and push. Without such a step, commit or push only if the
  user asks, following the project's git rules.

## Rules

- While executing a `main` step that writes code (whatever skill it is, yours or forge's), apply the
  project's active principles: `node $FORGE/scripts/principles.mjs show` (SOLID by default). Read them
  once per run before the first such step.
- Never mark a step done that did not run. If it cannot run (missing tool, app not served, no
  session), run it anyway so it records `blocked` with the reason.
- One fresh subagent at a time, foreground. Read reports, not raw logs.
- A failing script or hook is information: fix the cause. Never edit `state.json`, `contract.json`
  or `ticket.json` by hand.
- Between steps, one short progress line (step, verdict). No narration.
- With a worktree, end by giving its path: the user reviews (and commits, without a ship step) from there, and removes it
  with `git worktree remove <path>` once the branch is merged.
