---
name: workflow
description: Create or change the project's own forge workflows (.forge/workflows/<name>.json, e.g. one from a ticket and one for review feedback on a merge request) with the user — which skills run in which order, which run in a fresh context, which return a verdict, which loops retry fixes and where to pause — then validate and save it. Use when the user says "create my workflow", "change my forge workflow", "add a step", "plug my skill into forge", or when /forge:run reports that no workflow exists.
argument-hint: "[workflow name | preset name | 'show' | 'editor']"
---

# forge:workflow — the user's chain, not ours

forge imposes no chain. The user decides every step; you help them express it and you validate it.
`FORGE` = `${CLAUDE_PLUGIN_ROOT}`. Format reference: `$FORGE/docs/workflow.md`.

## Two ways, the user picks

- **Web editor**: `node $FORGE/scripts/ui.mjs` from the project root (it serves on
  http://localhost:4747, switches between workflows and writes `.forge/workflows/<name>.json` on save). Start it in the background, give the
  user the URL, and tell them to stop it with Ctrl+C or ask you to stop it. Argument `editor` = this.
- **Conversation** (default): the steps below.

## Conversation

1. Show what exists: `node $FORGE/scripts/workflow.mjs list` (`show` argument: print each as a numbered
   list and stop). Ask whether to change one of them or create a new one, and for a new one its name
   (lowercase, hyphens) and what it starts from: a ticket, a merge request (`"input":
   "merge-request"`, for review feedback) or a description (`"input": "text"`, to create the ticket with
   `forge:new-ticket`). Then show the presets (`node $FORGE/scripts/workflow.mjs presets`) as optional starting points, and the
   skills available here (`node $FORGE/scripts/workflow.mjs skills`) grouped by origin.
2. Ask the user to describe their chain in their own words ("first X, then Y, check with Z and W,
   fix with V, max two rounds, stop before commit"). If they name a preset, start from it.
3. Turn it into steps. For each step, decide with the user — ask only what you cannot infer:
   - `skill`: an exact skill name from the list (any name is allowed; warn if it is not installed);
   - `args`: what the skill expects, using `{input}` (the ticket or merge request given to the run),
     `{failed_reports}` (for a fix step: the reports of the checks that failed, so the fixing skill
     knows what to fix),
     `{ticket_id}` `{run_dir}` `{base}` `{project_root}`.
     Read the skill's `argument-hint` to propose them;
   - `context`: `fresh` for anything that judges work (review, compliance, tests), `main` otherwise;
   - `verdict: true` when the step answers pass/fail (required to be part of a loop);
   - `stop`: `if-questions` where the user wants to answer open questions, `always` where they want to
     review before going on (at least at the end is a good default; say so, do not impose it);
   - `when: "runtime"` for steps that need the running app;
   - `map: false` for steps that do not read code (the Graphify code map is on by default for every step);
   - `outputs`: files in the run folder the next steps depend on.
   - `notes`: instructions the user wants given to the agent at this step (a top-level `notes` for
     every step);
   - `rules`: special cases checked once the step is done, `{ "if": "<situation in words>", "then":
     "switch", "workflow": "<other workflow>", "ask": true|false }` or `{ "if": "…", "then": "stop" }`.
     Ask whether a switch should ask first or happen on its own. A workflow that works on another
     repository (the backend workflow of a frontend…) gets a top-level `"path": "<folder>"`; forge must
     be installed there.
4. Loops: for each "if it fails, fix and re-check": which verdict steps, which fix step (after them),
   how many rounds (1–5).
5. Show the result as a numbered list plus loops, in plain words, and the JSON. After the user agrees:
   write it to a temp file and `node $FORGE/scripts/workflow.mjs save <name> <file>`. If validation fails,
   fix with the user and retry. Never write `.forge/workflows/` directly. If several workflows start
   from the same kind of input, tell the user to mark one as default in the editor, or to pass
   `--workflow <name>` to `/forge:run`.

## Good advice to offer, not to force

- Checks in a fresh context catch far more than self-review.
- A plan or contract step before implementation gives every check a definition of done
  (`forge:plan` writes one; checks still work without it, against the ticket).
- Keep loops short (1–2 rounds); what is left goes to the final report.
