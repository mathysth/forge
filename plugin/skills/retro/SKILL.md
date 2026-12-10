---
name: retro
description: Find out why forge's own reviews let through the blocking comments colleagues left on a merge request — for each one, what forge reviewed, what it saw or missed and why (missing project knowledge, angle not checked, code not reviewed, finding dropped, wrong judgement) — and turn each cause into a lesson and a concrete proposal so the next reviews catch it. Read-only on the code. Use as the first step of a merge-request workflow, or when the user asks why a colleague found blocking issues after forge's review rounds.
argument-hint: "<merge request ref> <run_dir>"
---

# forge:retro — what the reviews missed, and why

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).

A colleague found a blocking problem that forge's reviews passed. The question is not whether the
colleague is right (the next steps handle the comments) but why forge did not see it first, so it
sees it next time. Be factual: every cause cites a comment and a forge report, file or the absence of
one. Do not modify source code.

Inputs: the merge request, `.forge/config.json` (`tickets`: how to reach the tracker), the forge runs
of this change in `.forge/runs/`, `.forge/rules/`, `.forge/calibration/`, the active principles, and
the workflows that ran (`.forge/workflows/`).

## 1. The colleagues' comments

Fetch the merge request's discussions, resolved and unresolved, the way `tickets.<source>.via` says
(`glab api "projects/:id/merge_requests/<n>/discussions"`, `gh api repos/{owner}/{repo}/pulls/<n>/comments`
plus review bodies, or the tracker's MCP tools). Keep human comments from anyone but the author; drop
bot and system notes. Note the source branch and the ticket it closes (branch `<ticket>-<slug>`,
"Closes #n" in the description).

Sort each comment: **blocking** (it asks for a code change because something is wrong: a bug, a
missed case, a test that proves nothing, a broken convention), **minor** (naming, wording, taste),
**question**. Only blocking comments are analysed; count the others.

## 2. What forge reviewed

Find every forge run of this change: `.forge/runs/mr-<n>/*` (older rounds included, e.g. folders
renamed `*.tour3`) and `.forge/runs/<ticket>/*` for the ticket's dev runs. For each, read `state.json`
(steps, verdicts, rounds, skipped fixes), the reports in `reports/`, `contract.json`, `plan.md`,
`progress.md`. Note, for each review, the commits or diff it covered (its report's scope) and its date.

No forge run at all: say so, and analyse against the rules and the workflow the change would have gone
through (`workflows.default` or the one starting from a ticket).

## 3. Why each blocking comment got through

For each blocking comment, pick the one primary cause, with evidence:

| Cause | Means | Evidence |
|-------|-------|----------|
| `not-reviewed` | The code it points to came after the last forge review, or no review step ran on it | commit dates vs report dates, the step skipped in `state.json` |
| `found-dropped` | A forge report flagged it, but the verdict passed, the fix skipped it or the loop ran out of rounds | report `path:line`, `state.json` history |
| `missing-knowledge` | It depends on a project or business rule forge had nowhere: not in the ticket, rules, principles, features or calibration | where it should have been written |
| `missing-angle` | The knowledge was available but no review looked from that angle (a test that passes without the fix, several records instead of one, migrations, performance…) | the review skill or step notes that lack it |
| `wrong-judgement` | A review looked at this code and judged it fine | report `path:line` with the wrong reasoning |
| `not-verifiable` | It needed what forge did not have: data, the running app, a service that was down | the check marked blocked or not run |
| `not-a-defect` | On reflection it is a preference or a disagreement, not a miss | the comment and the code |

Read the code at the commented line before deciding; a comment can be wrong, and then the cause is
`not-a-defect`.

## 4. What changes next time

For each cause, one concrete proposal at the strongest level that works (as `forge:correct` ranks
them): a check in `checks.verify`, a test, a rule in `.forge/rules/`, a fail example in
`.forge/calibration/` (the colleague's case, generalised), a note on the review step of the workflow
("check that each new test fails without the change"), a step that is missing (runtime, design), or
more loop rounds. `not-reviewed` usually means a review step must run again after the last change.

Write each recurring-mistake cause as one line under `## Lessons` in `<run_dir>/progress.md` (create
the file if needed): the learning pass turns lessons that come back into rules. Do not write rules,
calibration or workflows yourself: they are proposals for the user.

## 5. Report

Write `<run_dir>/retro.md` in `project.report_language`:

```
# Retro: <merge request>, <n> blocking comments out of <total>

Reviews by forge: <runs, rounds, steps and verdicts, one line each>

| # | Comment (one line) | Cause | Evidence | Proposal |

## Pattern
<what the causes have in common, two or three sentences: the one change that would have caught most>
```

Answer with the counts per cause and the main proposal, three lines at most.

## Sensitive data

Merge request comments and tickets can contain personal or customer data. Keep quotes short, in the
run directory only; lessons and proposals are generalised, never ticket text or data from the code.
