---
name: plan
description: Turn a fetched ticket into a contract (numbered, observable requirements with how each will be verified) and a short implementation plan grounded in the codebase, and list the questions only the user can answer. Use as the planning step of a forge run, or when the user asks to scope or plan a ticket before coding.
argument-hint: "<run_dir>"
---

# forge:plan — agree on "done" before writing code

Inputs: `<run_dir>/ticket.md` (and `ticket.json`, `linked/`), `<run_dir>/decisions.md` if it exists,
`graphify-out/GRAPH_REPORT.md`, `.forge/rules/`, `.forge/features/`.
Outputs: `contract.json`, `plan.md`, and `questions.md` only when something is genuinely ambiguous.
`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).

## 1. Research (facts, not opinions)

Locate the code the ticket touches: entry points, components, endpoints, tests, neighbouring screens.

- If `graphify-out/` exists: refresh it with `map.graphify.update` from the config (default
  `graphify update .`), read `GRAPH_REPORT.md`, then ask the graph before grepping:
  `graphify query "<concept from the ticket>"`, `graphify explain "<symbol>"`,
  `graphify path "<A>" "<B>"`. Exit code 3 means an ambiguous name (pick a candidate), 4 means no match.
- Without a graph, or to confirm what the graph says, read the code; use a subagent (Explore) for wide
  searches and keep only its conclusions.

The graph points you to the code; it is not evidence. Every claim you rely on gets a `file:line` you
actually read.

## 2. Contract

Write `<run_dir>/contract.json` once (the guard hook makes it script-only afterwards):

```json
{
  "ticket": { "id": "…", "title": "…", "url": "…" },
  "created_at": "<ISO date>",
  "requirements": [
    { "id": "R1", "text": "observable behavior", "source": "description | comment <author> <date> | linked <id> | implicit",
      "kind": "explicit | implicit", "verify": "browser | cli | test | review | none", "results": {} }
  ],
  "out_of_scope": ["things the ticket does not ask for"],
  "history": []
}
```

- One requirement = one observable behavior a reviewer can check: what is displayed, what is called,
  what must not change. Not an implementation detail.
- The ticket is the reference. A behavior you would like but the ticket does not ask for goes to
  `out_of_scope`.
- Add the obvious implicit requirements (empty state, missing permission, error state, unchanged
  neighbouring screen) and mark them `implicit`.
- `verify` says how it will be proven. `none` only for what no check can prove; say why in the text.
- Then run `node $FORGE/scripts/contract.mjs check <run_dir>` and fix until it passes.

## 3. Plan

`<run_dir>/plan.md`: ordered steps, each ending in something verifiable. Each step has the files it
touches (`file:line`), the change in one line, and the check that proves it (command, test, screen).
Prefer the smallest change that satisfies the contract; reuse existing patterns from the map and rules.
For every unit the plan adds or changes, give its responsibility in one phrase and its
dependencies, and check them against the active principles (`node $FORGE/scripts/principles.mjs show`).
If the plan grows beyond a handful of files or introduces a new library, pattern or abstraction, put
that choice in `questions.md` instead of deciding.

## 4. Questions

Before writing a question, read the Default rules in `.forge/rules/` (`learn.mjs collect` gives the
absolute `rules_dir` from a worktree): one that settles it is applied, not asked, and `plan.md` says
"Applied default <rule id>: <choice>" so the user can overrule it.

Write `<run_dir>/questions.md` only for decisions the code, the ticket and the defaults cannot settle: contradictory
ticket and comments, two plausible readings, scope expansion, product choices. Each question is
self-contained, offers 2–4 options and your recommendation. No questions about things you can verify
yourself. When `decisions.md` exists, apply it: amend the contract with
`contract.mjs amend … --reason "decision: …"` and update the plan.
