---
name: fix
description: Address the findings of a forge run's evaluators (verify, runtime, review or custom) point by point, inside the contract, then hand back to the evaluators. Use as the fix step of a forge run, or when the user asks to process evaluation or review findings for a ticket.
argument-hint: "<run_dir> [<failed report>...]"
---

# forge:fix — close the findings, nothing else

Inputs: the failed check reports passed after `<run_dir>` (also listed by `run.mjs next` in `failed_checks`), `contract.json` if present,
`plan.md`, `.forge/rules/`. Output: code changes and a section in `<run_dir>/progress.md`.

Code map: run `node ${CLAUDE_PLUGIN_ROOT}/scripts/map.mjs refresh` first. When it reports a map, reach
the code of each finding through `graphify explain "<Symbol>"`, and run `graphify affected` on what you
change so the fix does not break a caller.

1. List every `fail` finding from the reports, with its evidence. Ignore `warn` unless it is trivially
   inside the contract.
2. For each finding decide, in writing in `progress.md`:
   - **fix**: it is a real defect against the contract, a rule or a check → fix the root cause;
   - **dispute**: the evaluator is wrong → give the evidence (`file:line`, command output). The next
     evaluation will judge it again; do not argue twice;
   - **out of scope**: it asks for something the contract does not cover → leave it, note it.
3. Run the plan's checks and `checks.verify` again after the fixes and record the results.
4. Do not touch requirements, tests or checks to make them pass: no deleted test, no removed
   assertion, no skip. Do not widen the scope.
5. When this is not the first round (`retry`), the previous fix rested on a wrong premise. Write that
   premise in `progress.md`, prove or disprove it first (read the code, run it), and change approach
   rather than retry a variant of the same fix.
6. Fixes respect the active principles (`node ${CLAUDE_PLUGIN_ROOT}/scripts/principles.mjs show`) like the
   original code: no quick fix that breaks SRP or adds a conditional branch where a variant belongs.

When a finding reveals a mistake likely to happen again (same pattern, wrong convention), add one line
under "Lessons" in `progress.md`; `/forge:correct` turns those into rules.
