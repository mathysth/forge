---
name: design
description: Fresh-context design review of the change against the project's active principles (SOLID by default, plus any in .forge/principles/) — every violation cited with principle, unit and file:line — ending with a pass/fail/blocked verdict. Use as a verdict step in any forge workflow, or when the user asks whether the current changes respect SOLID or the project's design principles.
argument-hint: "<run_dir>"
---

# forge:design — does the change respect the principles?

`FORGE` = `${CLAUDE_PLUGIN_ROOT}`.
Principles: `node $FORGE/scripts/principles.mjs show` (from the project root). If none are active,
write `verdict: pass` with the line "no principles configured" and stop.

1. Scope: `git diff <base>...HEAD` (`<base>` is the run's base branch: `base` in `<run_dir>/state.json`, else `branch.base` in the config) plus `git diff` and untracked files. Only units added or
   modified there can fail. List them (class, component, service, module, function) with `file:line`.
2. For each unit and each principle, apply the principle's own "Check" question. Read enough of the
   surrounding code to judge (callers, interfaces, existing patterns); the project's established
   pattern is the baseline. Run `node $FORGE/scripts/map.mjs refresh` first; when it reports a code
   map, get callers and dependents from `graphify explain` and `graphify affected` instead of reading
   whole folders, and run `graphify cycles` to catch an import cycle the change introduces.
3. Weigh against minimal change: an abstraction introduced with a single implementation and no stated
   need is a finding too (over-engineering), not a pass.
   Formatting, naming taste and style a formatter or linter owns are not findings.
4. Report to the path given (default `<run_dir>/reports/design.<n>.md`):

```
verdict: pass|fail|blocked
## Findings
- [fail] <principle> — <unit> — <what is wrong, one line> — <file:line> — <smallest fix, one line>
- [warn] … (untouched code, or debatable)
## Units reviewed
<unit> — <responsibility in one phrase> — ok | see findings
```

`fail` if any `[fail]`. Never modify code. If a `[fail]` keeps recurring across runs, add it to the
"Lessons" of `progress.md` so `/forge:correct` can turn it into a lint rule.
