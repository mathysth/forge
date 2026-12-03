---
name: correct
description: Turn recurring mistakes into enforced rules — collect lessons from forge runs, review comments and user corrections, fix each at the strongest level that works (architecture, types, lint, CI, hook, tests, feature map, then written rule), and keep the rule index current. Use when the user says "make sure this doesn't happen again", after a review with repeated comments, or periodically on finished runs.
argument-hint: "[run_dir | 'recent' | pasted review comments]"
---

# forge:correct — mistakes become structure

Written instructions are the weakest guardrail: agents forget or skip them. A mistake fixed by a lint
rule, a type, a test or a hook cannot come back. Prefer those.

## 1. Collect

From the argument: the "Lessons" sections of `progress.md` in `.forge/runs/*/` (`recent` = runs of the
last 14 days), evaluator findings that appeared more than once, or review comments the user pasted.
Group them into mistake classes: one class = one thing that should never be written that way again.

## 2. Pick the strongest enforcement, per class

In this order, stop at the first that works:

1. **Architecture**: make the wrong path impossible (move code, remove the old helper, one entry point).
2. **Types / compiler**: stricter type, branded id, exhaustive switch.
3. **Lint / static analysis**: an existing rule turned on, a `no-restricted-*` rule, a phpstan/eslint
   custom rule.
4. **CI or hook**: a script in `checks.verify` or `checks.on_edit`, or a git blocked pattern.
5. **Test**: a regression test that fails on the bad case.
6. **Feature map**: when the mistake is "did not know how X works".
7. **Written rule** in `.forge/rules/`, last resort.

For 1–5, prove it: show that the new check rejects the bad case and accepts a valid one. Changes to
shared lint/CI config are proposals for the user, not silent edits: they affect the whole team.

## 3. Record

Each class gets a file in `.forge/rules/` (template `${CLAUDE_PLUGIN_ROOT}/templates/rule.md`) with `enforced_by` set to what enforces it now. Remove or merge
rules that a tool now enforces. Report: classes found, enforcement chosen, what is still only text.
