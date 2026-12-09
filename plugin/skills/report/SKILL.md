---
name: report
description: Write the final report of a forge run — verdict per requirement with evidence, open findings, checks, how to test by hand, proposed lessons — so the user can approve in one read. Use as the last step of a forge run, or when the user asks for the summary of a run.
argument-hint: "<run_dir>"
---

# forge:report — one page to decide

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).
Inputs: `node $FORGE/scripts/contract.mjs summary <run_dir>`, `node $FORGE/scripts/run.mjs status <run_dir>`,
the latest report of each verdict step, `progress.md`, `git diff --stat <base>...HEAD` (`<base>` is the run's base branch: `base` in `<run_dir>/state.json`, else `branch.base` in the config), `git status --short`.
Without `contract.json`, build the requirements table from the requirements listed in the latest
verdict reports.

Write `<run_dir>/final.md` in `project.report_language`:

1. **Verdict** in one line: "Ready: n/n requirements proven" or "Not ready: X failing, Y unverified".
   Ready only if every requirement that can be verified passes.
2. **Requirements**: table R-id, requirement, overall status, evidence (one line each).
3. **Open findings**: failing or disputed findings left after the last loop, and why.
4. **Checks**: each command and its result, including checks that could not run and why.
5. **Changes**: diff stat, branch, uncommitted files that belong to the change.
6. **Manual test**: where to go in the app, what to do, what to expect, and any command to trigger
   background work. Short, numbered.
7. **Out of scope, proposed** and **Lessons** from `progress.md`.
8. **Suggested commit message**: one line, Conventional Commits, in the repository's commit language.

Then tell the user the verdict and the open items in three lines at most, with the path to `final.md`.
Do not commit or push here: the user does it, or a `forge:ship` step if their workflow has one.
