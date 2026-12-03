---
name: runtime
description: Prove a forge run's requirements by driving the running app like a user — browser for web apps (Claude in Chrome or Playwright), commands for CLIs and APIs — watching console and network, and write a pass/fail/blocked report. Runs in a fresh context as an evaluate step; also use when the user asks to test a ticket in the browser or in the running app.
argument-hint: "<run_dir>"
---

# forge:runtime — does it work for a user?

Tests prove the code does what it does. This step proves the app does what the ticket asks.

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).
Inputs: `<run_dir>/contract.json`, `ticket.md`, `.forge/config.json` (`runtime`), `.forge/features/`.

No `contract.json` (the user's workflow has no planning step): derive the requirements from
`ticket.md` yourself, list them in the report as R1…Rn with their source, and skip `contract.mjs set`.

## 1. Scenarios from the contract

For every requirement with `verify: browser | cli`, write at least one scenario: start state, action,
expected observable result (exact text, request `METHOD /path → status`, or no change). Add two edge
cases and two non-regression checks on neighbouring features the diff touches. Use the feature map
for how to reach each screen and which selectors and calls to expect. Write them at the top of the
report before running anything.

## 2. Environment, checked not assumed

- `runtime.url` answers (e.g. `curl -s -o /dev/null -w '%{http_code}' <url>`). If not, verdict
  `blocked` with `runtime.start_hint`; never start long-running servers yourself.
- Only hosts in `runtime.allowed_hosts`. Anything else is someone's real environment: do not touch it.
- Note branch, short HEAD and whether the tree is dirty: the dev server serves the working tree.

## 3. Drive

- `runtime.browser = "claude-in-chrome"`: load the Chrome tools in one ToolSearch call, open a new tab
  (it shares the user's session), close only tabs you opened. If a login screen appears, stop with
  `blocked`: never type credentials, reset passwords or read tokens.
- `"playwright"`: use the Playwright MCP or `npx playwright` against the same URL.
- `runtime.kind = "cli" | "api"`: run the commands or requests the scenario defines.
- After each scenario read console errors and network requests to the app's API. An expected call that
  is missing is a failure, like a 4xx/5xx.
- Native `alert/confirm/prompt` dialogs freeze browser automation: check in code first; if native, mark
  the scenario not run.
- Irreversible actions (permanent delete, emails, purges) need the user's approval: mark not run.
  Restore state you changed when an inverse action exists.
- Three attempts at most on an unresponsive action, then record it and move on.
- Screens can show personal data: keep screenshots in the conversation, never on disk; reports use
  placeholders, never real names or identifiers.

## 4. Record and report

For each requirement: `contract.mjs set <run_dir> <R-id> pass|fail|unverified --by runtime --evidence "<scenario, what was seen, request → status>"`.

```
verdict: pass|fail|blocked
## Environment
## Scenarios
S1 (R1) <action> → expected … → observed … → OK|KO|not run (reason)
## Console and network
## Not run, and how the user can run them
## Observations outside the contract
## If KO: hypotheses file:line (no fix)
```

`fail` if any scenario is KO. `blocked` if none is KO but some could not run. Never modify code.
