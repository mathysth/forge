---
name: init
description: Install forge in the current project — detect stack, ticket tracker, check commands and runtime, map the codebase with Graphify, write .forge/ after the user approves, then hand over to forge:workflow so the user builds their own chain. Use when the user says "forge init", "set up forge here", "install the harness in this project", or wants to change the project's forge workflow or tracker.
argument-hint: "[path to project, default: current directory]"
---

# forge:init — give the project a harness

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).
Nothing is written before the user approves the proposal (step 6). If `.forge/` already exists, this is
an update: show a diff of what would change instead of overwriting.

## 1. Detect (read-only)

- **Stack and commands**: manifests (`package.json` scripts, `composer.json`, `pyproject.toml`,
  `Cargo.toml`, `go.mod`, `Makefile`, `docker-compose*.yml`), CI files, `CLAUDE.md` / `AGENTS.md`.
  Propose `checks.on_edit` (fast, per-file: lint, format check) and `checks.verify` (type-check,
  targeted tests). Prefer commands that run on the host; if they only work inside containers, say so.
  Never propose auto-fixers that rewrite whole files (`--fix`, `--write`): checks only.
- **Ticket tracker**: from `git remote -v` (gitlab → `gitlab`, github.com → `github`). Ask when it
  could be Linear or Jira, or when issues live elsewhere. Check the CLI or env var it needs (`glab auth
  status`, `gh auth status`, `LINEAR_API_KEY`, Jira env vars) and report what is missing.
- **Branching**: default branch, branch naming seen in `git branch -a`, commit message language and
  style from `git log --oneline -20`.
- **Runtime**: web app (dev server port from scripts or config), CLI, API, or none. Browser:
  `claude-in-chrome` if the user works in their own Chrome session, otherwise `playwright`.
- **Existing skills and agents**: `.claude/skills`, `.claude/commands`, `.claude/agents`,
  `~/.claude/skills`, installed plugins. Note which ones look like intake, plan, implement, evaluate,
  fix or report steps.

## 2. Map the codebase

forge does not build its own map: it uses Graphify (github.com/Graphify-Labs/graphify, PyPI package
`graphifyy`) and reads its output. Commands come from `map.graphify` in the config so they can be
adjusted per project.

1. `graphify --version`. If missing, stop this step and give the user the install command
   (`uv tool install graphifyy`, or `pipx install graphifyy`; Python 3.11+). Do not install it yourself.
   Beware of look-alike packages: only `graphifyy` from Graphify-Labs is official.
2. Build the graph with `map.graphify.extract` (default `graphify extract . --code-only`). Code-only
   parses with tree-sitter locally: nothing leaves the machine. Only drop `--code-only` if the user
   explicitly wants docs and images in the graph and accepts that their content is sent to an LLM API.
3. Check that `graphify-out/GRAPH_REPORT.md` and `graphify-out/graph.json` exist, and try one
   `graphify query "<main domain concept>"` to prove queries work. Report the result.
4. Add `graphify-out/` to the ignore file chosen in step 5.
5. Do not run `graphify install` or `graphify claude install`: they register skills and hooks in the
   user's Claude Code settings. forge only needs the CLI and `graphify-out/`. Mention them as optional.

## 3. Workflow

forge has no default chain. Once `.forge/config.json` is written (step 6), hand over to
`/forge:workflow`: the user builds their own workflow there, in conversation or in the web editor,
optionally starting from a preset. Mention the skills you found in step 1 that could be steps.
If the user wants to stop after init, tell them `/forge:run` will refuse until a workflow exists.

## 4. Rules and features (seed only)

- `.forge/rules/`: one file per rule found in `CLAUDE.md`, contributing guides or lint config that is
  not already enforced by a tool, using `$FORGE/templates/rule.md`. Set `enforced_by` honestly.
- `.forge/features/`: leave empty or seed 1–3 features with `$FORGE/templates/feature.md`;
  `/forge:features` fills it later.
- `.forge/calibration/`: empty, with a README line saying what goes there.

## 5. Where forge files live

Ask: commit `.forge/` (shared with the team, `runs/` ignored) or keep it local (whole `.forge/` in
`.git/info/exclude`, nothing touches the team's `.gitignore`). Default to local in repositories the
user does not own.

Ask which git commands agents may never run (`git.blocked`). Propose the list in
`$FORGE/templates/config.json` (force push, `reset --hard`, `rebase`…); `push` and `commit` are
the user's call: blocking them also stops a `forge:ship` step.

## 6. Proposal → approval → write

Present in one message: detected values, config, graph status, rules list, ignore
strategy, and anything missing (CLI, auth, env var). After approval write `.forge/config.json`, rules,
and ignore `.forge/runs/` (and `graphify-out/`).
Then validate: each `checks.on_edit` command is
run once on an existing file to prove it works. Report what passed and what did not, then go to step 3.
