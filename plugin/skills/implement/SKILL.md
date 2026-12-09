---
name: implement
description: Implement a forge run's plan step by step against its contract, running the project's checks after each step and keeping progress.md current. Use as the implementation step of a forge run, or when the user asks to implement an already-planned ticket.
argument-hint: "<run_dir>"
---

# forge:implement — build exactly the contract

Inputs: `<run_dir>/contract.json`, `plan.md`, `decisions.md`, `.forge/rules/`, `.forge/config.json`.
Output: code changes in the working tree and `<run_dir>/progress.md`.

Code map: run `node ${CLAUDE_PLUGIN_ROOT}/scripts/map.mjs refresh` first. When it reports a map, find
the code each plan step names through it rather than by reading folders, and before changing the
signature or behavior of an existing symbol run `graphify affected "<Symbol>"`: every caller it lists
is updated in the same step or noted in `progress.md`.

1. Branch: the base is the run's `base` (`<run_dir>/state.json`; it can differ per ticket, e.g. a
   release branch), else `branch.base`. If the current branch is that base, or HEAD is detached
   (a forge worktree starts detached at the base), create a branch from it:
   if `branch.pattern` is `tracker`, use `branch` from `ticket.json` (the name the tracker suggests),
   otherwise expand the pattern (`{id}`, `{slug}` from the ticket title, lowercase, ascii, hyphens).
   If you are already on another branch, stay on it. If the working
   tree has unrelated uncommitted changes, stop and say so instead of mixing them in.
2. Read every rule in `.forge/rules/`. Rules are constraints, not suggestions.
   Read the active principles too (`node ${CLAUDE_PLUGIN_ROOT}/scripts/principles.mjs show`, SOLID by
   default) and apply them to every unit you write or modify, without refactoring untouched code.
3. For each plan step, in order:
   - make the change, matching the surrounding code style and comment density;
   - run the check the plan names; the `on_edit` hook also lints each edited file, and its failures
     must be fixed before the next step;
   - append to `progress.md`: step, files, check run, result.
4. At the end run every command in `checks.verify` from the config and record the results in
   `progress.md`. A check that cannot run (service down, container broken) is recorded as such with
   the error, not skipped silently.
5. Stay inside the contract. Something worth doing that the contract does not cover goes to
   `progress.md` under "Out of scope, proposed", never into the diff.
6. Root causes over workarounds: no disabled tests, no swallowed errors, no default values that hide a
   failure. If you cannot find why something breaks, write it in `progress.md` and continue with what
   you can do; the evaluators and the report will surface it.

Do not commit, push or open a merge request: that is the user's, or a `forge:ship` step if their workflow has one.
