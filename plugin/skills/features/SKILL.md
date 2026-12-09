---
name: features
description: Create or refresh the project's feature map in .forge/features/ — one short file per user-facing feature describing how to reach it, how to drive it (selectors, commands, API calls), test data and pitfalls — so runtime evaluators stop rediscovering the app. Use when the user asks to map features, after forge:runtime struggled to reach a screen, or when the app changed.
argument-hint: "[feature name | 'refresh' | path in the app]"
---

# forge:features — teach the agent to drive the app

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).
Template: `$FORGE/templates/feature.md`. One file per feature, `.forge/features/<kebab-name>.md`,
under ~60 lines.

1. Find features from routes, menus and navigation components (web), commands (CLI) or endpoints (API).
   Run `node $FORGE/scripts/map.mjs refresh` first; when it reports a code map, start from
   `graphify query "routes"` (or "commands", "endpoints") and `graphify explain` on each entry point.
   Without an argument, start with the ones most recent runs touched (`git log` and `.forge/runs/`).
2. For each, from the code: route or command, how a user gets there, main actions, the requests each
   action sends (`METHOD /path`), stable selectors (prefer roles, labels, `data-*`), required data or
   permissions, known pitfalls (native dialogs, feature flags, async jobs, caches).
3. When a runtime is configured and reachable, confirm the path once in the app; mark the file
   `verified: <date>` or `verified: no`.
4. `refresh`: for each existing file, check that the route, selectors and calls still exist in the
   code; update or mark stale. Delete features that no longer exist.

Never put real personal or customer data in feature files: use demo identifiers or placeholders.
