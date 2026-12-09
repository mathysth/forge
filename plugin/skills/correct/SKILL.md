---
name: correct
description: Turn recurring mistakes and recurring questions into enforced rules — collect lessons, repeated failures and answers the user keeps giving from forge runs, review comments and user corrections, fix each at the strongest level that works (architecture, types, lint, CI, hook, tests, feature map, then written rule), and keep the rule index current. Use when the user says "make sure this doesn't happen again", after a review with repeated comments, periodically on finished runs, or with `auto` at the end of a forge run.
argument-hint: "[auto | run_dir | 'recent' | pasted review comments]"
---

# forge:correct — mistakes become structure

Written instructions are the weakest guardrail: agents forget or skip them. A mistake fixed by a lint
rule, a type, a test or a hook cannot come back. Prefer those.

## 1. Collect

`FORGE` = `${CLAUDE_PLUGIN_ROOT}`. `node $FORGE/scripts/learn.mjs collect` gives, for every recent run:
the questions the user answered and their answers (`questions`, `decisions`), the reports of checks
that failed (`failing_reports`, read them), and the `lessons` of `progress.md`; plus the existing
rules and the absolute `rules_dir` to write to (the main checkout, also from a worktree).

From the argument:
- `auto`: those traces. A class counts only when it shows up in **2 runs or more** (distinct tickets),
  at least one of them in `pending`. Below that, write nothing.
- one or more `run_dir`s, or `recent`: the traces of those runs, or of the runs of the last 14 days.
  Text after them says what to look at (e.g. "look at: code-review found problems"), from the app.
- pasted review comments: the comments themselves.

Group them into classes. Two kinds:
- **Mistake**: one thing that should never be written that way again (same finding in several
  reports, same lesson).
- **Default**: a question the user answered the same way more than once (same choice, same scope
  limit, same convention). Next time it is applied, not asked.

Skip a class an existing rule already covers; if that rule did not prevent it, strengthen the rule
instead. Flag rules that a tool now enforces, or that no run has needed for a long time, for removal.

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

Each class gets a file in `rules_dir` (template `${CLAUDE_PLUGIN_ROOT}/templates/rule.md`) with
`enforced_by` set to what enforces it now and `evidence` listing the runs it came from. A default
uses the Default shape of the template. Rules are project files the team may share: write the
generalised rule only, never ticket text, answers verbatim or data from the runs (they can be
personal or sensitive). Remove or merge rules that a tool now enforces.

In `auto`, only written rules (level 7) and feature-map notes are written without asking. Levels 1–5
change code or shared config: put them in the rule file under **Proposed guard** and in your answer,
for the user to accept. Then run `node $FORGE/scripts/learn.mjs mark <pending runs…>`, even when
nothing reached the threshold.

Answer in `project.report_language`, at most three lines: the rule files written or changed (path and
one-line rule), the guards proposed, the rules flagged for removal. With nothing new, answer
"nothing new".
