# forge reference

Everything about forge in one page. For a quick start, see the [README](../README.md).

## Why forge

Coding agents are good at writing code and bad at being consistent. forge makes them reliable by moving the reliability **out of prompts and into structure**:

| Idea | What it means in practice |
|------|---------------------------|
| **Your workflow, not ours** | You compose the chain from any skills: forge's, your own (`/ticket`, `/review`…), other plugins'. Nothing is imposed. |
| **Order lives in a script** | `run.mjs` decides the next step from a state file. The agent cannot skip, reorder or invent steps. |
| **Fresh-context checks** | A step marked *fresh* runs in a new subagent that only sees the ticket, the diff and the reports, never how the code was written. It judges far more honestly. |
| **Loops with a ceiling** | When a check fails, a fix step runs with the check's report, then the check runs again, at most *N* times. No infinite loops. |
| **Special cases** | "If the ticket only touches the backend, switch to the `back-only` workflow (ask me first)". Written in plain words, checked after the step. |
| **Contract first** (optional) | `forge:plan` turns a ticket into numbered, observable requirements with how each is proven. Every check verifies against them. |
| **Mechanical guardrails** | Hooks block risky git commands, protect run files from hand edits and run your linters after every edit. |
| **Mistakes become rules** | `/forge:correct` turns a review comment into the strongest enforcement available (lint rule, type, test, then written rule). |
| **Any tracker** | GitLab, GitHub, Linear, Jira or plain markdown files, through a CLI, an API key or an MCP server. |

Inspired by Anthropic's posts on long-running agent harnesses (initializer and progress files, planner/generator/evaluator, sprint contracts) and by Lauren Tan's *pstack* (verification first, feature maps, lessons encoded in structure).

---

## Requirements

- **Node.js 18+**
- **Claude Code** (the `claude` CLI): forge installs itself as a plugin there.
- **git**: forge works inside a git repository.
- Optional, depending on your setup:
  - `glab` (GitLab) or `gh` (GitHub), logged in, or an MCP server for your tracker;
  - `LINEAR_API_KEY`, or `JIRA_EMAIL` + `JIRA_API_TOKEN`, or an MCP server;
  - Graphify (`uv tool install graphifyy`) for a code map agents query instead of reading folders: recommended, it saves tokens on every step that reads code;
  - Claude in Chrome (or Playwright), for steps that test the running app in a browser.

`forge doctor` tells you which of these it found.

---

## Install

In the repository you want to equip:

```bash
npx github:mathysth/forge install
```

The installer:

1. **Looks at the project**: ticket tracker (from the git remote and installed CLIs), base branch, framework and dev URL, lint and type-check commands.
2. **Shows the setup it would use** and asks one question: use it, or change something (arrow keys, Space, Enter).
3. **Asks where forge's files live**: kept on your machine only (`.forge/` and `graphify-out/` go to `.git/info/exclude`, the team's `.gitignore` is untouched), or committed with the project (only `.forge/runs/` and `graphify-out/` are ignored).
4. **Adds the Claude Code plugin** (user scope) from this repository.
5. **Builds the Graphify code map** if Graphify is installed.
6. **Lets you pick a workflow**: open the web editor, or start from a template and save it under a name.

| Option | Effect |
|--------|--------|
| `--yes` | Take the detected setup without any question (good for scripts). |

To use the `forge` command afterwards without `npx`:

```bash
npm install -g github:mathysth/forge
```

**Plugin only** (no CLI), from inside Claude Code:

```
/plugin marketplace add mathysth/forge
/plugin install forge@forge
```

Then run `/forge:init` in the project.

---

## Quick start

```bash
cd my-project
npx github:mathysth/forge install     # set up .forge/ and the plugin
npx github:mathysth/forge ui          # draw your workflow in the browser
```

Then, in Claude Code, in the same project:

```
/forge:run 123
```

forge fetches ticket 123, creates the branch the ticket suggests, runs each step of your workflow, loops on failed checks, and stops with a report for you to approve.

---

## Commands

### CLI

| Command | What it does |
|---------|--------------|
| `forge install [--yes]` | Set up forge in the current project (see [Install](#install)). |
| `forge ui [--port N] [--no-docker]` | Open the web app in your browser (default port `4747`, bound to `127.0.0.1` only). It runs in Docker, which mounts your home folder; `--no-docker` runs it directly with Node (the app must then be built: `npm run build` in `app/`). Run it from a project to open that one, or from anywhere to open the last one; the project menu at the top of the sidebar switches between your forge projects (kept in `~/.config/forge/projects.json`) without restarting. |
| `forge check` | Validate `.forge/config.json` and every workflow of the project. |
| `forge doctor` | Show which tools forge can use here: Claude CLI, plugin, tracker access, Graphify, config, workflows, code map. |
| `forge add <file\|url> [--name N] [--force]` | Install a workflow someone exported. |
| `forge update` | Update the Claude Code plugin (every scope it is installed in) and the `forge` command. In an open Claude Code session, then run `/reload-plugins`. |

Without a global install, prefix with `npx github:mathysth/forge`, e.g. `npx github:mathysth/forge ui`.

### Slash commands in Claude Code

**Running work**

```
/forge:run 123                        # GitLab/GitHub issue number (tracker from .forge/config.json)
/forge:run ABC-42                     # Linear or Jira key
/forge:run https://…/issues/123       # any issue URL
/forge:run !456                       # a merge request: picks the workflow that starts from a MR
/forge:run 123 --workflow hotfix      # pick a workflow by name
/forge:run 123 --base release/2.3     # this ticket starts from another branch than branch.base
/forge:run status 123                 # where a run is: steps, verdicts, loop rounds, pauses
```

**All skills**

| Skill | Arguments | Role |
|-------|-----------|------|
| `/forge:init` | `[project path]` | Detect stack, tracker, checks and runtime, map the code with Graphify, write `.forge/`, then hand over to `forge:workflow`. Same job as `forge install`, from inside Claude Code. |
| `/forge:run` | `<ticket \| MR> [--workflow name] [--base branch] \| status <ref>` | The orchestrator. Executes your workflow in the order `run.mjs` gives and handles pauses. |
| `/forge:workflow` | `[name \| preset \| show \| editor]` | Build or change a workflow by conversation, or open the web editor. |
| `/forge:intake` | `<ticket> [run_dir] \| list [--milestone M] [--label L] [--assignee A] [--cycle current]` | Fetch a ticket with its comments and links into the run, or list tickets. |
| `/forge:plan` | `<run_dir>` | Write the contract (numbered requirements and how to prove each), the plan, and open questions. |
| `/forge:implement` | `<run_dir>` | Build the plan step by step, running the project checks after each step. |
| `/forge:verify` | `<run_dir>` | Fresh evaluator: does the diff satisfy every requirement, respect the rules and pass the checks? |
| `/forge:design` | `<run_dir>` | Fresh evaluator: the change against SOLID and your own design principles. |
| `/forge:runtime` | `<run_dir>` | Fresh evaluator: drive the running app (browser, CLI or API) to prove requirements. |
| `/forge:fix` | `<run_dir>` | Address the failing findings of the evaluators inside a loop. |
| `/forge:report` | `<run_dir>` | Write `final.md`: verdict per requirement, evidence, manual test steps, suggested commit message. |
| `/forge:ship` | `<run_dir> [--mr]` | Commit the change with the suggested message, push the branch, and with `--mr` open the merge request (`glab` or `gh`). Never forces, never amends, refuses the base branch. To approve before it runs, make the step before it stop. |
| `/forge:correct` | `[auto \| run_dir \| recent \| pasted review comments]` | Turn mistakes, repeated failures, answers you keep giving and review comments into enforced rules. `auto` runs at the end of each run. |
| `/forge:new-ticket` | `draft\|create <run_dir> [description]` | Draft a ticket from a description, grounded in the code, then create it in your tracker (CLI, API or MCP, as configured) and save it in the run. The `new-ticket` template starts from a description: `/forge:run "what it is about" --workflow new-ticket`. |
| `/forge:retro` | `<MR> <run_dir>` | Why colleagues found blocking issues after forge's reviews: for each blocking comment, what forge reviewed and the cause of the miss, with lessons and proposals in `retro.md`. Put it first in a merge-request workflow. |
| `/forge:features` | `[feature \| refresh \| path in the app]` | Create or refresh the feature map the runtime evaluator uses to find its way in the app. |

forge also ships an agent, **`forge:evaluator`**: a read-only reviewer used by default for fresh-context checks.

---

## Workflows

A workflow is an ordered list of **steps** (each runs one skill), optional **retry loops** and optional **special cases**. It lives in `.forge/workflows/<name>.json`.

### The web editor

```bash
forge ui
```

A local, single-page editor: no account, nothing leaves your machine.

| Action | How |
|--------|-----|
| **Add a step** | Press the **+** between two steps and pick a skill, drag a skill from the left panel onto the flow, or press the **+** next to a skill. The step gets settings guessed from the skill; click its card to fine-tune. |
| **Read a skill** | Click a skill in the left panel (or **Read the skill** in a step's panel): its `SKILL.md` opens in a reader with a table of contents. |
| **Find a skill** | Search box on the left; ★ keeps favorites at the top. Every skill installed on your machine is listed: forge's, your own, other plugins'. |
| **Reorder** | Drag cards, or use the arrows on a card. |
| **Branch on failure** | Drag the **if fails** handle of a check onto the step that fixes it, or drop it in empty space and pick a skill. A red arrow shows the branch, a dashed arrow the way back, with the maximum number of re-checks (− / +). |
| **Add a special case** | Press the orange **+ case** on the left edge of a card: write the situation, choose *switch to workflow X* or *stop and tell me*, and whether to ask first. |
| **Move things around** | Drag fix branches and special cases to tidy the diagram (positions are saved; the engine ignores them). Hold **Space** and drag, or drag with the middle button, to pan; **Recenter** puts it back. |
| **Edit a step** | Click its card: skill, what it receives, notes for the agent, special cases, who runs it, pauses, when it runs, advanced options. Every field is explained in plain words. |
| **Several workflows** | Switcher at the top: open, create, **duplicate**, delete, mark one as default. |
| **Comfort** | Light and dark theme, resizable right panel, collapsible left panel, `Ctrl/⌘ + S` to save, live validation, raw JSON view. |

Every save goes through the same validation as the CLI. The server listens on `127.0.0.1` only and refuses writes without its own header.

### Steps

| Field | Default | Values | Meaning |
|-------|---------|--------|---------|
| `id` | required | lowercase, digits, hyphens | Unique name, shown on cards and in reports. |
| `skill` | required | any skill name | Invoked as is: `forge:verify`, `ticket`, `my-plugin:review`… |
| `args` | empty | text with placeholders | What the skill receives, as if you typed `/skill …` yourself. |
| `context` | `main` | `main` \| `fresh` | `fresh`: a new subagent that never saw the code being written. Use it for anything that judges work. |
| `agent` | auto | subagent type | For fresh steps. Default: `forge:evaluator` for checks, `general-purpose` otherwise. |
| `verdict` | `false` | boolean | The step is a **check**: it must answer `pass`, `fail` or `blocked` and write a report. Only checks can trigger a loop. |
| `stop` | `never` | `never` \| `if-questions` \| `always` | Pause after the step: never, only if it wrote questions for you, or always (e.g. before commit). |
| `when` | `always` | `always` \| `runtime` | `runtime`: skipped in projects that declared no running app. |
| `outputs` | none | file names in the run folder | Files the step must create; forge refuses to mark it done until they exist. |
| `notes` | none | text | Instructions given to the agent with the skill; they win over the skill's defaults. |
| `rules` | none | list | Special cases, see below. |

Top-level keys: `version` (`2`), `name`, `description`, `input` (`ticket` \| `merge-request` \| `text`: a description in words, e.g. for a workflow that creates the ticket with `forge:new-ticket`), `notes` (given to every step), `steps`, `loops`, `layout` (editor positions only: `{ "<step id>": { "x": 640, "y": 140, "z": 1 } }`, ignored when running).

### What a step receives (placeholders)

| Placeholder | Becomes | Example |
|-------------|---------|---------|
| `{input}` | The ticket or merge request given to the run | `1794`, `!2345`, a URL |
| `{failed_reports}` | In a loop's fix step: the report files of the checks that failed this round, space-separated (empty elsewhere) | `.forge/runs/1794/dev/reports/review.1.md` |
| `{ticket_id}` | The run id | `1794`, `mr-2345` |
| `{run_dir}` | The run folder | `.forge/runs/1794/dev` |
| `{base}` | The branch the work starts from | `develop` |
| `{project_root}` | Absolute path of the project | `/home/me/my-project` |
| `{ticket_ref}` | Alias of `{input}` (older workflows) | |

### Retry loops

```json
"loops": [
  { "id": "retry-review", "checks": ["conformity", "review"], "fix": "address", "max": 2 }
]
```

When execution reaches the `fix` step: if one of the `checks` failed and fewer than `max` rounds were done, the fix step runs (with `{failed_reports}`), then the checks run again. Otherwise the fix step is skipped and the run goes on.

- `checks`: verdict steps placed before the fix step. `fix`: a non-verdict step, one loop per fix step. `max`: 1 to 5.
- A `blocked` check (it could not judge) does not trigger a fix; it is reported.
- Several independent loops are fine (a code-review loop, then a browser-test loop).

### Notes and special cases

```json
{
  "id": "intake",
  "skill": "forge:intake",
  "args": "{input} {run_dir}",
  "notes": "The comments of the ticket matter as much as its description.",
  "rules": [
    { "if": "the ticket only touches the backend", "then": "switch", "workflow": "back-only", "ask": true },
    { "if": "a data migration is needed", "then": "stop" }
  ]
}
```

- **Notes** are passed to the agent every time the step runs (workflow-level `notes` come first).
- **Special cases** are checked by the agent **once the step is done**, from what it actually saw. A case applies only on clear evidence, and the agent must say what it saw.
  - `then: "switch"` moves the run to another workflow of the project, on the same ticket and base branch. `ask: true` (default) pauses and asks you first; if you say no, the current workflow goes on. `ask: false` switches on its own and tells you in one line. The new run remembers where it came from.
  - If the target workflow **runs in another repository** (see below), the switch goes there.
  - `then: "stop"` pauses and tells you what was seen; it goes on when you say so.
- `forge check` and `run.mjs start` refuse a switch to a workflow that does not exist.

### A workflow for another repository

Set **Path** on a workflow (`"path": "/home/me/backend"` in its file) when it works on another repository, for example the backend workflow of a frontend. Paste the folder or pick it with **Browse…**; it can be absolute, start with `~/`, or be relative to the project holding the workflow. Whether you run it directly or a special case switches to it, forge starts the run in that repository, with its base branch, checks and worktree, on the ticket's URL so it finds the same issue. forge must be installed there; the workflow file does not have to be.

### Several workflows

A project can have as many workflows as it needs, for example `dev` (starts from a ticket) and `review-feedback` (starts from a merge request, to process a colleague's comments).

Which one a run uses:

1. the one named with `--workflow`;
2. else the only workflow whose `input` matches what you gave (`!123` or a merge-request URL → `merge-request`, words with spaces that are not a link → `text`, anything else → `ticket`);
3. else the project default (`workflows.default` in `config.json`, set from the editor).

Each run has its own folder: `.forge/runs/<id>/<workflow>/`.

### Copy and share a workflow

- **Into another of your projects**: **Copy to a project** in the editor, then the folder (paste it or **Browse…**). A relative `path` is adjusted so it still points at the same repository.
- **With a colleague**: **Export** downloads `<name>.json`. They install it with `forge add <name>.json` (or a URL, GitHub links work), or **Import a workflow** in the editor's workflow menu. `--name` keeps both if the name is taken, `--force` replaces. forge lists the skills it uses that are not forge's, so they can install them.

### Templates

| Template | Chain |
|----------|-------|
| **Full forge chain** | intake → plan → implement → verify → design → runtime → fix (loop) → report |
| **Minimal** | intake → implement → verify → fix (loop) → report |
| **Example: your own skills** | intake → build → compliance → review → address (loop) → browser → address-ui (loop) → handoff |

Pick one in the editor (*Templates* tab) or during `forge install`, then make it yours.

---

## Running a ticket

```
/forge:run 123
```

1. **Start**: `run.mjs start` picks the workflow and creates `.forge/runs/123/<workflow>/` with a state file. Running the same command again **resumes** the run.
2. **Loop**: the orchestrator asks `run.mjs next` for the next step, runs the skill (in the conversation, or in a fresh subagent), records it with `run.mjs done`, and repeats. It never decides the order itself.
3. **Checks** write a report starting with `verdict: pass|fail|blocked`, followed by evidence (command and output, request and status, or `file:line`).
4. **Pauses** happen only where the workflow says: questions you must answer, a step marked `stop: always`, a special case. Your answers go to `decisions.md`.
5. **End**: the report step writes `final.md` and pauses. You review it. With a `forge:ship` step after it (add it to your workflow if you want it), your go commits and pushes, and opens the merge request if the step has `--mr`; without one, you commit yourself. forge commits or pushes only through a step you put in your workflow.

Worktrees: with `worktree.enabled`, `run.mjs start` creates `.forge/worktrees/<id>` from the base (detached), copies `worktree.copy` files into it, and the orchestrator runs `worktree.setup` there, then works only inside it. A switch within the project keeps the same worktree; a switch to a workflow that runs in another repository creates the worktree there. Remove it with `git worktree remove <path>` once the branch is merged.

Branches: by default forge uses the branch name the tracker suggests (GitLab, Linear), else `<id>-<slug>`. Use `--base` when a ticket starts from another branch than the configured base.

---

## Ticket trackers

Each tracker is reached through a CLI, an API key or an **MCP server**, chosen per project (`tickets.<source>.via`). A project can reach several trackers: the main one for bare numbers, the others by URL or key.

| Source | `via: cli` | `via: api` | `via: mcp` |
|--------|------------|------------|------------|
| GitLab | `glab` logged in | `GITLAB_TOKEN` + `tickets.gitlab.repo` (and `base_url` for a self-hosted instance) | GitLab MCP server |
| GitHub | `gh` logged in | `GITHUB_TOKEN` + `tickets.github.repo` | GitHub MCP server |
| Linear | — | `LINEAR_API_KEY` | Linear MCP server or claude.ai connector |
| Jira | — | `tickets.jira.base_url` + `JIRA_EMAIL` + `JIRA_API_TOKEN` | Jira / Atlassian MCP server |
| Files | markdown files in `.forge/tickets/` | | |

In MCP mode the script hands over to the agent (scripts cannot call MCP tools): the agent fetches with the server's tools, writes the normalized ticket, and `ticket.mjs validate` checks it.

---

## Configuration

`.forge/config.json` is written by `forge install` and safe to edit by hand (`forge check` validates it).

| Key | Meaning |
|-----|---------|
| `project.name`, `project.stack` | Detected project name and stack. |
| `project.report_language` | Language of messages and reports (`en`, `fr`, …). Code and commit messages stay in English. |
| `tickets.source` | Main tracker: `gitlab`, `github`, `linear`, `jira` or `file`. |
| `tickets.<source>.via` | `cli`, `api` or `mcp`, plus `repo`, `team`, `base_url`, env var names, `mcp_server`. |
| `branch.base` | Default branch new work starts from (overridable per run with `--base`). |
| `worktree.enabled` | `true`: each ticket is worked on in its own git worktree, `<worktree.dir>/<ticket id>` (default `.forge/worktrees/`), created detached at the base; your checkout is never touched. Asked during `forge install`, off by default. |
| `worktree.copy` | Untracked files copied from your checkout into each new worktree, e.g. `[".env"]`. |
| `worktree.setup` | Your command run in each new worktree before the first step, e.g. `composer install`. Empty by default: forge does not guess it. |
| `branch.pattern` | `tracker` (use the branch name the ticket suggests) or a pattern like `{id}-{slug}`. |
| `checks.on_edit` | Commands run after each edit of a matching file: `[{ "match": "\\.(ts|vue)$", "run": "npx eslint {file}", "timeout": 60 }]`. |
| `checks.verify` | Commands the checks run on the whole change (lint, type-check, tests). |
| `principles` | Active design principles, default `["solid"]`. |
| `runtime.kind` | `none`, `browser`, `api` or `cli`, with `runtime.url`, `browser`, `start_hint`, `allowed_hosts`. |
| `git.blocked` | Git commands the guard refuses (`push --force`, `push -f`, `push --delete`, `reset --hard`, `rebase`, `commit --amend`, `clean -f…`, `branch -D`). You choose them at `forge install`; edit the list any time. A `forge:ship` step stops if `push` or `commit` is in it. |
| `learn.auto` | `true` by default: at the end of a run, a fresh agent runs `/forge:correct auto` and writes what came back in 2 runs or more to `.forge/rules/`. |
| `map` | Code mapper (Graphify) and its commands. |
| `workflows.default` | Workflow used when several fit. |
| `paths` | Where runs, rules, features and calibration examples live. |

---

## Guardrails

Hooks shipped with the plugin, **active only in projects that have `.forge/config.json`**:

- **Git guard** (`PreToolUse` on Bash): commands listed in `git.blocked` are refused.
- **Read-only evaluator** (`PreToolUse`): inside the `forge:evaluator` subagent, edits outside the runs folder and git commands that change the checkout are refused.
- **Protected run files** (`PreToolUse` on Edit/Write): `ticket.json`, `contract.json` and `state.json` cannot be hand-edited once they exist; they change only through their scripts.
- **Checks after edits** (`PostToolUse`): `checks.on_edit` commands run on the edited file; a failure goes straight back to the agent.

---

## Design principles, rules and feature maps

- **Principles**: `config.principles` lists what agents apply while coding and check on the diff (SOLID ships with forge). Add your own in `.forge/principles/<name>.md`; a file with the same name overrides the shipped one. `forge:design` is a dedicated fresh review you can add as a check.
- **Rules**: `.forge/rules/`, one rule per file with what enforces it. `/forge:correct` creates them from mistakes, preferring a lint rule, a type or a test over prose.
- **Feature map**: `.forge/features/` describes how to reach and observe each feature in the running app; `forge:runtime` uses it. `/forge:features refresh` updates it.
- **Calibration**: `.forge/calibration/` holds examples of what this project counts as a real defect; the evaluators read them before judging.
- **Code map**: Graphify writes `graphify-out/` (ignored by git) so agents query the code structure instead of reading folders, which saves tokens. Before every step, `run.mjs` refreshes the map and hands the agent how to query it, whatever the skill (your own included); turn it off per step with `"map": false` (the *Code map* switch in the editor). Forge's own skills also call `scripts/map.mjs refresh` when run alone. In a ticket's worktree it copies the main checkout's map, then updates it to the code on disk (local, no LLM, skipped when nothing changed). Steps then ask `graphify query`, `explain`, `affected` (what depends on a symbol) and `path` before opening files. Without Graphify, they fall back to grep and an Explore subagent.

---

## Project files

```
.forge/
  config.json          tracker, branches, checks, runtime, git guard, paths
  workflows/           your workflows, one file each (dev.json, review-feedback.json…)
  rules/               one rule per file, with what enforces it
  principles/          your own design principles (SOLID ships with forge)
  features/            feature map for the runtime evaluator
  calibration/         examples that calibrate the evaluators
  tickets/             tickets as markdown files (file tracker only)
  runs/                per-run state (ignored by git)
  worktrees/           one checkout per ticket, if worktrees are on (ignored by git)
graphify-out/          code map (ignored by git)
```

A run folder:

```
.forge/runs/<id>/<workflow>/
  state.json           owned by run.mjs: workflow snapshot, statuses, loop rounds, pauses
  ticket.json          fetched ticket, read-only
  ticket.md            readable ticket, comments in order
  contract.json        requirements and results (if a planning step wrote one), script-only
  plan.md, progress.md
  questions.md         open questions → pause
  answered/            questions already answered
  decisions.md         your answers
  reports/<step>.<n>.md
  final.md
```

---

## Low-level scripts

The skills call these; you rarely need them, but they help when debugging. Run them from the project root with `node <plugin>/scripts/<script>.mjs`.

**`run.mjs`**: the run state machine

| Command | Effect |
|---------|--------|
| `start <ref> [--workflow name] [--base branch]` | Create or resume `.forge/runs/<id>/<workflow>/`. |
| `next <run_dir>` | Print the next step to execute, a pause, or `{done: true}`. |
| `done <run_dir> <step> [--verdict pass\|fail\|blocked] [--report path] [--rule n --reason "…"]` | Record a finished step (and a special case that applies). |
| `answered <run_dir>` | Clear a questions pause once the answers are in `decisions.md`. |
| `resume <run_dir>` | Clear a pause after you said to go on (or declined a switch). |
| `switch <run_dir>` | Start the workflow a special case switches to: same input and base, or, for a workflow that runs in another repository, there with its own base and worktree. |
| `status <run_dir>` | Steps, verdicts, loop rounds, pauses, switches. |

**`workflow.mjs`**: workflows

| Command | Effect |
|---------|--------|
| `list` | Workflows of the project, their input and steps. |
| `check [name\|file]` | Validate one workflow, or all of them. |
| `save <name> <file\|->` | Validate and write `.forge/workflows/<name>.json`. |
| `delete <name>` | Remove a workflow. |
| `skills` | Skills installed on this machine and in this project. |
| `presets` | Templates shipped with forge. |

**`ticket.mjs`**: trackers

| Command | Effect |
|---------|--------|
| `fetch <ref> [--source …]` | Print the normalized ticket (exit 3 in MCP mode: the agent fetches). |
| `list [--source …] [--milestone M] [--label L] [--assignee A] [--cycle current] [--jql "…"]` | List tickets. |
| `validate <file>` | Check a ticket written by an agent in MCP mode. |

**`contract.mjs`**: the definition of done

| Command | Effect |
|---------|--------|
| `check <run_dir>` | Validate `contract.json`. |
| `set <run_dir> <R-id> <pass\|fail\|unverified\|unverifiable> --by <step> --evidence "…"` | Record a requirement result. |
| `amend <run_dir> --add "…" --source "…" --reason "…"` or `--drop <R-id> --reason "…"` | Change the contract, with a log entry. |
| `summary <run_dir>` | Results per requirement. |

**`learn.mjs`**: `pending` (runs changed since the last learning pass), `collect` (their traces, recent runs and existing rules), `mark <run…>` (record them as read).

**`tests.mjs`**: `weakened <base>`, test files the change deleted, or that lost tests or assertions or gained skips.

**`principles.mjs`**: `list` (active principles and their files), `show` (their full text).

**`map.mjs`**: `refresh`, bring the Graphify code map of the current repository up to date (copied from the main checkout into a worktree first) and print how to query it.

**`ui.mjs`**: `node ui.mjs [--port 4747]`, the web editor server that `forge ui` runs.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| The editor says *"server is older than the page"*, or a feature answers *not found* | The `forge ui` server loads its code once at start. Stop it (`Ctrl+C`) and run `forge ui` again after updating forge. |
| `no .forge/config.json found` | Run `forge install` (or `/forge:init`) in the project root. |
| `several workflows start from a ticket` | Pass `--workflow <name>`, or mark one as default in the editor. |
| `a rule switches to "x", which does not exist` | Create workflow `x`, or change the special case. |
| `…where forge is not installed` | Run `forge install` in that other project. |
| Ticket fetch exits with code 3 | The tracker is set to `via: mcp`: the agent fetches through the MCP server; check that the server is connected in Claude Code. |
| A tool is missing | `forge doctor` lists what forge found and how to install the rest. |

---

## Repository layout

```
.claude-plugin/marketplace.json   marketplace entry: the plugin is in plugin/
plugin/               what Claude Code loads
  .claude-plugin/plugin.json      plugin manifest
  skills/<name>/      forge:* skills (SKILL.md)
  agents/evaluator.md forge:evaluator, the read-only reviewer
  hooks/              git guard, read-only evaluator, per-edit checks
  scripts/            what the skills call: run, workflow, ticket, contract, learn, tests, principles, ui
  scripts/trackers/   one file per ticket tracker: gitlab, github, linear, jira, file
  scripts/lib/        shared by scripts, hooks and the CLI: config, workflows, skills, learning, CLI helpers
  templates/          config, workflow templates, ticket/rule/feature templates
  principles/solid.md shipped design principles
app/                  the web app (Vue 3 + TypeScript + Vite)
  Dockerfile, compose.yaml   how forge ui builds and runs it
package.json          the forge CLI (bin: forge)
bin/forge.mjs         the forge command: reads the subcommand and hands over to cli/
cli/                  install, add, update, check and doctor, plus what they share (shell, detect)
docs/                 architecture, reference, workflow format
```

No build step for the plugin, and a single runtime dependency (`@clack/prompts`, for the installer). Only the web app is built, by Docker.

---

## Credits

- Anthropic engineering: [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents), [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps).
- Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack).
- [Graphify](https://github.com/safishamsi/graphify), for code maps.
