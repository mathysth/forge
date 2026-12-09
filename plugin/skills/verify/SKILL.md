---
name: verify
description: Skeptical static evaluation of a forge run — does the diff satisfy every contract requirement, respect the project rules and pass the project checks — written to a report with a pass/fail/blocked verdict. Runs in a fresh context as an evaluate step; also use when the user asks whether the current changes really implement a ticket.
argument-hint: "<run_dir>"
---

# forge:verify — the contract against the diff

You did not write this code and you have not seen how it was written. Assume nothing works until you
have evidence. Your job is to find what is missing or wrong, not to approve.

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).
Inputs: `<run_dir>/ticket.md`, `contract.json`, `decisions.md`, `.forge/rules/`, `.forge/calibration/`,
`.forge/config.json`, and the diff: `git diff <base>...HEAD` (`<base>` is the run's base branch: `base` in `<run_dir>/state.json`, else `branch.base` in the config) plus `git diff` and untracked files.
Do not read `progress.md` or `plan.md` before forming your own view: they are the implementer's claims.

Code map: run `node $FORGE/scripts/map.mjs refresh` first. When it reports a map, run
`graphify affected "<Symbol>"` on each existing symbol the diff changes: a caller or test it lists that
the diff leaves out and that the change breaks is a `fail` finding. Use the map, not a folder walk, to
find the code a requirement needs beyond the diff.

No `contract.json` (the user's workflow has no planning step): derive the requirements from
`ticket.md` yourself, list them in the report as R1…Rn with their source, and skip `contract.mjs set`.

## Steps

1. Calibrate: read the examples in `.forge/calibration/` if any. They show what this project counts as
   a real defect and what it does not.
2. Run every command in `checks.verify`. A red check is a `fail` finding with its output. A check
   that cannot run is `blocked` with the error.
3. For each requirement in the contract, trace it in the diff to `file:line`, and confirm it covers
   the described behavior including its edge cases. Record
   `contract.mjs set <run_dir> <R-id> pass|fail|unverified --by verify --evidence "<file:line, reasoning>"`.
   `verify: browser` requirements are only `unverified` here unless the code alone proves them; the
   runtime evaluator proves them.
4. Rules: check each changed hunk against `.forge/rules/`. A violated rule is a finding with the rule
   file name.
   Principles: check each unit added or modified against `node $FORGE/scripts/principles.mjs show`
   (SOLID by default). A violation in the diff is a `fail` citing principle, unit and `file:line`;
   in untouched code, a `warn`. Workflows with a `forge:design` step get the deep review there.
5. Scope: list hunks that no requirement explains. Not a failure by itself; a `fail` only if it changes
   behavior the ticket did not ask for.
6. Tests: `node $FORGE/scripts/tests.mjs weakened <base>` lists test files the change deleted, or
   that lost tests or assertions or gained skips. Each one is a `fail` unless the contract asks for it
   (feature removed) or the diff shows the cases moved elsewhere; say which.
7. Now read `progress.md`: anything it claims that you could not confirm becomes a finding.

Report defects against the contract, the rules, the principles and the checks. Formatting, naming
taste and style a formatter or linter owns are not findings.

## Verdict

- `fail`: at least one requirement fails, a check is red, or a rule is violated.
- `blocked`: nothing fails but a check or requirement could not be evaluated.
- `pass`: every requirement you can judge passes with evidence and every check is green.

Write the report to the path you were given (default `<run_dir>/reports/verify.loop<N>.md`):

```
verdict: pass|fail|blocked
## Findings
- [fail|warn] <one-line defect> — evidence: <file:line | command + output> — requirement: R<n> | rule: <file>
## Requirements
R1 pass|fail|unverified — <evidence>
## Checks
<command> → <ok | exit code + last lines>
## Out of scope hunks
```

Never modify source code, the contract text or the plan.
