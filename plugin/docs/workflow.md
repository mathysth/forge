# forge workflow format (version 2)

forge ships no default chain. Each project defines its own workflows in `.forge/workflows/<name>.json`
(for example `dev` from a ticket, `review-feedback` from a merge request), built with `/forge:workflow`
(conversation) or the web app (`forge ui`). `/forge:run` refuses to start without a
valid workflow. Presets in `templates/workflows/` are optional starting points. A legacy
`.forge/workflow.json` is read as the workflow `default` and moved into `workflows/` on the next save.

## Which workflow a run uses

`/forge:run <ref> --workflow <name>` picks one explicitly. Without it, `run.mjs` takes the only workflow
whose `input` matches the ref (a merge request link, `!123` or a pull request URL → `merge-request`,
words with spaces that are not a link → `text`, anything else → `ticket`), else `workflows.default` from `.forge/config.json` among those, else it
asks. Each run lives in `.forge/runs/<id>/<workflow>/` (`<id>` is `mr-123` for a merge request), so the
same ticket can go through several workflows.

The orchestrator never decides the order: `plugin/scripts/run.mjs` does, from a snapshot of the workflow taken
when the run starts. Validate any file with `node plugin/scripts/workflow.mjs check [file]` (or `forge check`).

```json
{
  "version": 2,
  "name": "My chain",
  "description": "optional",
  "steps": [
    { "id": "intake", "skill": "forge:intake", "args": "{ticket_ref} {run_dir}" },
    { "id": "build",  "skill": "my-ticket",    "args": "{ticket_id}", "stop": "if-questions" },
    { "id": "review", "skill": "code-review",  "args": "{base}", "context": "fresh", "verdict": true },
    { "id": "fixes",  "skill": "my-fixes",     "args": "{run_dir}/reports" },
    { "id": "report", "skill": "forge:report", "args": "{run_dir}", "stop": "always" }
  ],
  "loops": [
    { "id": "quality", "checks": ["review"], "fix": "fixes", "max": 2 }
  ]
}
```

Top level: `version` (2), `name`, `description`, `input` (`ticket` default, `merge-request`, or `text`: a description, for a workflow that creates the ticket; such a run has no worktree, `{input}`, `{ticket_ref}` and `{ticket_id}` become the created ticket once `ticket.json` exists, and a switch carries that ticket),
`steps`, `loops`.

## Steps

Steps run in order. Any skill can be a step: forge's, the project's, the user's, another plugin's.

| Field     | Default  | Values | Meaning |
|-----------|----------|--------|---------|
| `id`      | required | lowercase, digits, hyphens | Unique; used in reports and contract results. |
| `skill`   | required | skill name | Invoked as is (`forge:verify`, `my-skill`, `plugin:skill`). |
| `args`    | empty    | text with placeholders | `{input}` (the ticket or merge request given to the run; `{ticket_ref}` is an alias) `{failed_reports}` (in a loop's fix step: the reports of the checks that failed this round, space-separated; empty elsewhere) `{ticket_id}` (run id) `{run_dir}` `{base}` `{project_root}`. |
| `context` | `main`   | `main` \| `fresh` | `fresh` runs in a new subagent that only sees the run folder. Use it for anything that judges work, and for fix steps: they start from the failed reports and the run folder, not from the reasoning that produced the bug. |
| `agent`   | auto     | subagent type | For fresh steps. Default `forge:evaluator` for verdict steps, `general-purpose` otherwise. |
| `model`   | auto     | `haiku` \| `sonnet` \| `opus` \| `fable` \| a full model id | The model of the agent that runs the step. Unset: the session's. A step with a model runs in a fresh agent, even if `context` is `main`. |
| `effort`  | auto     | `low` \| `medium` \| `high` \| `xhigh` \| `max` | The reasoning effort of that agent. Unset: the default. Like `model`, it makes the step run in a fresh agent. |
| `verdict` | `false`  | boolean | The step must end with `pass` / `fail` / `blocked` and a report. Required to be a loop check. |
| `stop`    | `never`  | `never` \| `if-questions` \| `always` | `if-questions`: pause if the step wrote `questions.md`. `always`: pause for the user's go-ahead. |
| `when`    | `always` | `always` \| `runtime` | `runtime`: skipped when `config.runtime.kind` is `none`. |
| `map`     | `true`   | boolean | The Graphify code map. On: `run.mjs` refreshes the map before the step and tells the agent how to query it, whatever the skill. `false`: the agent is told not to use it. |
| `outputs` | none     | paths in the run folder | `run.mjs done` refuses to complete the step until they exist. |
| `notes`   | none     | text | Instructions given to the agent with the skill. They win over the skill's defaults. A top-level `notes` applies to every step, before the step's own. |
| `rules`   | none     | list of special cases | See below. |

## Special cases (rules)

A rule is a situation written in plain words, checked by the agent once the step is done:

```json
"rules": [
  { "if": "the ticket only touches the backend", "then": "switch", "workflow": "back-only", "ask": true },
  { "if": "a data migration is needed", "then": "stop" }
]
```

- `then: "switch"`: move the run to another workflow of the project, on the same input and base. The
  new run lives in `runs/<id>/<workflow>/` and remembers where it came from. `ask` (default `true`)
  pauses to ask the user first; `false` switches on its own and tells them. When the target workflow
  has a `path`, the new run starts in that repository (see below), on the ticket's URL.
- `then: "stop"`: pause and tell the user what was seen; go on when they say so.
- The agent records a rule with `run.mjs done <run_dir> <step> --rule <n> --reason "<evidence>"`.
  Only the first matching rule counts. Declining a switch goes on with the current workflow.
- `workflow.mjs check` and `run.mjs start` refuse a switch to a workflow that does not exist.

## Another repository (path)

A top-level `"path": "/home/me/backend"` says the workflow works on another repository (absolute,
`~/…`, or relative to the project that holds the workflow). Run directly or through a switch, its run, its
worktree, its base branch and its checks are that repository's; forge must be installed there. The
run keeps its own copy of the steps, so the workflow file does not need to exist in that repository.

## Loops

A loop says: when execution reaches the `fix` step, if any of the `checks` failed and fewer than `max`
rounds were done, run the fix step, then run the checks again. Otherwise skip the fix step and go on.

- `checks`: ids of verdict steps placed before the fix step.
- `fix`: id of a non-verdict step. One loop per fix step.
- `max`: 1 to 5 rounds.
- A `blocked` check does not trigger a fix; it is reported.
- Several independent loops are allowed (e.g. code review loop, then browser test loop).

## What a skill used as a step should do

- **Verdict step**: leave a report whose first line is `verdict: pass|fail|blocked` at the path
  `run.mjs next` gives (the fresh subagent writes it from the skill's output if the skill does not).
  If `contract.json` exists, record per-requirement results with `contract.mjs set … --by <step id>`.
  No source changes.
- **Other steps**: do their job; produce what `outputs` lists; write `questions.md` in the run folder for
  decisions only the user can make (paused only if the step's `stop` allows it).
- Only a step that is meant to (`forge:ship` or a skill of yours) commits or pushes. Put a step that stops before it to approve first.

## Run folder

```
.forge/runs/<id>/<workflow>/
  state.json          owned by run.mjs (workflow snapshot, statuses, loop rounds, pauses)
  ticket.json         fetched by ticket.mjs, read-only
  ticket.md           readable ticket, comments in order
  contract.json       requirements + results (if a planning step wrote one), script-only after creation
  plan.md, progress.md
  questions.md        open questions → pause
  answered/           questions already answered
  decisions.md        the user's answers
  reports/<step>.<n>.md
  final.md
```

## Design principles

`config.principles` lists the principles agents apply and check (default `["solid"]`). Each name
resolves to `.forge/principles/<name>.md` in the project, else to the plugin's `principles/<name>.md`.
`node plugin/scripts/principles.mjs list|show` prints them. The orchestrator applies them in every code-writing
`main` step (including your own skills), `forge:plan`, `forge:implement` and `forge:fix` follow them,
`forge:verify` checks them on the diff, and `forge:design` is a dedicated fresh-context review you can
add to any workflow as a verdict step.

## Guardrails (hooks)

Active only where `.forge/config.json` exists.

- `git.blocked` patterns are refused in Bash (`push --force`, `reset --hard`, …).
- `contract.json`, `ticket.json` and `state.json` cannot be hand-edited once they exist.
- `checks.on_edit` commands run after each edit of a matching file; a failure is fed back to the agent.
