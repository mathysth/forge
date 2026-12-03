# forge

A project harness for Claude Code. Install it once, run `/forge:init` in any repository, then hand it
tickets. It keeps agent output stable by moving reliability out of prompts and into structure:

- **Contract first**: every ticket becomes numbered, observable requirements with how each is proven.
- **Fresh-context evaluators**: the code is judged by agents that did not write it, against the ticket.
- **State in files, order in a script**: `run.mjs` decides the next step; skills cannot skip or reorder.
- **Mechanical guardrails**: hooks block risky git commands, protect run artifacts and lint every edit.
- **Mistakes become rules**: `/forge:correct` encodes lessons at the strongest level (lint, types, tests…).
- **Your workflow**: you compose the chain from any skills (yours, forge's, other plugins'), with
  explicit loops and pauses. Nothing is imposed.
- **Design principles**: SOLID by default (applied while coding, checked on the diff), plus your own
  principles in `.forge/principles/`.
- **Any tracker**: GitLab, GitHub, Linear, Jira or markdown files.

Inspired by Anthropic's harness posts (initializer/progress files, planner/generator/evaluator,
sprint contracts) and Lauren Tan's pstack (verification first, feature maps, encode lessons in
structure).

## Install

In the project you want to equip, one command:

```bash
npx github:mathysth/forge install
```

It looks at the project (ticket tracker, base branch, framework and dev URL, lint and type-check),
shows the setup it would use and asks one thing: use it, or change something (arrow keys, Space,
Enter). It also adds the Claude Code plugin, builds the Graphify code map if Graphify is installed,
and lets you build your workflow in the web editor or start from a template.

`--yes` takes the detected setup without questions. Other commands: `forge ui` (workflow editor),
`forge doctor` (which tools forge can use), `forge check`.

Plugin only, from Claude Code: `/plugin marketplace add mathysth/forge`, then `/plugin install forge@forge`.

## Use

```
/forge:run 123            # GitLab/GitHub issue number (tracker from .forge/config.json)
/forge:run ABC-42         # Linear or Jira key
/forge:run <issue URL>
/forge:run status 123
/forge:run 123 --base release/2.3   # this ticket starts from another branch than branch.base
/forge:run !456                     # a merge request: runs the workflow that starts from a MR
/forge:run 123 --workflow hotfix    # pick a workflow by name
/forge:intake list --milestone <sprint>
/forge:correct recent
/forge:features refresh
```

The run stops only for questions you must answer and for final approval. It never commits or pushes
on its own.

## Skills

| Skill | Role |
|-------|------|
| `forge:init` | Detect stack, tracker, checks, runtime; map the code with Graphify; write `.forge/`, then hand over to `forge:workflow`. |
| `forge:run` | Orchestrator. Executes your workflow, handles stops. |
| `forge:workflow` | Build your own workflow (conversation or local web editor). |
| `forge:intake` | Fetch ticket + comments + links into the run. |
| `forge:plan` | Contract, plan, questions. |
| `forge:implement` | Build the plan, checks after each step. |
| `forge:verify` | Fresh evaluator: contract vs diff, rules, checks. |
| `forge:design` | Fresh evaluator: the change against SOLID and your own principles. |
| `forge:runtime` | Fresh evaluator: drive the running app (browser/CLI/API). |
| `forge:fix` | Address failing findings inside a loop. |
| `forge:report` | `final.md`: verdict, evidence, manual test, commit message. |
| `forge:correct` | Lessons → enforced rules. |
| `forge:features` | Feature map for the runtime evaluator. |

## Project files

```
.forge/
  config.json      tracker, branch, checks, runtime, git guard, paths
  workflows/       your workflows, one file each (e.g. dev.json from a ticket, review-feedback.json from a MR)
  (graphify-out/ at repo root: code graph, ignored)
  rules/           one rule per file, with what enforces it
  principles/      your own design principles (SOLID ships with forge)
  features/        feature map
  calibration/     examples that calibrate evaluators
  runs/<ticket>/   per-ticket state (ignored)
```

See [`plugins/forge/docs/workflow.md`](plugins/forge/docs/workflow.md) for the step contract.

## Tracker setup

Each tracker is reached through a CLI, an API key or an **MCP server**, chosen per project in
`forge install` (`tickets.<source>.via` in `.forge/config.json`). A project can reach several trackers:
the main one for bare numbers, the others by URL or key (`ABC-123` → Linear unless the project uses Jira).

| Source | `via: cli` | `via: api` | `via: mcp` |
|--------|------------|------------|------------|
| gitlab | `glab` logged in | — | GitLab MCP server connected |
| github | `gh` logged in | — | GitHub MCP server connected |
| linear | — | `LINEAR_API_KEY` | Linear MCP server or claude.ai connector |
| jira   | — | `tickets.jira.base_url`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | Jira/Atlassian MCP server |
| file   | markdown files in `.forge/tickets/` | | |

In MCP mode the script hands over to the agent (scripts cannot call MCP tools): the agent fetches with
the server's tools, writes the normalized ticket, and `ticket.mjs validate` checks it.
