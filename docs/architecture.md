# How forge works

forge is a harness around Claude Code: it turns "here is a ticket" into a repeatable chain of steps
(read the ticket, plan, code, review, test, fix, report) that the user defines once, runs on any
ticket, and that gets stricter about the project's mistakes over time.

## The idea in four parts

1. **Skills do the thinking.** Each step of a chain is a Claude Code skill: forge's own
   (`forge:plan`, `forge:verify`…), the user's (`/ticket`, `/review`…) or another plugin's. A skill is
   a Markdown file of instructions, not code.
2. **Scripts keep the order and the facts.** The agent never decides what comes next or rewrites
   what was agreed. It asks `run.mjs` for the next step and reports back when the step is done. The
   ticket, the contract (what "done" means) and the run's state are files that only scripts write.
   A run can stop at any point and resume later, even in a new session.
3. **Hooks enforce the rules on every action.** Before each command, a hook blocks the git commands
   the user chose to forbid and hand edits of the files scripts own. After each edit, another runs
   the project's linters on that file, so mistakes are fixed while the agent is still on them.
4. **Fresh eyes judge the work.** A check step can run in a new agent that only sees the ticket, the
   contract and the diff, never how the code was written. When a check fails, its report goes to a
   fix step, then every check runs again, a limited number of times.

## A run, from ticket to report

```
/forge:run 1794
   │
   ├─ run.mjs start ─────── picks the workflow, creates .forge/runs/1794/<workflow>/state.json
   │
   └─ loop: run.mjs next ── "run step X with these arguments"
            │
            ├─ the agent runs the skill (in the session, or in a fresh agent for a check)
            │     intake    → ticket.mjs fetch   → ticket.json
            │     plan      → contract.mjs       → contract.json + plan.md (questions? → pause)
            │     implement → code               (hooks: lint after each edit, git guard)
            │     checks    → reports/<step>.<n>.md, verdict pass | fail | blocked
            │     fix       → reads the failed reports, then the checks run again (max N rounds)
            │     report    → final.md (pause for the user)
            │
            └─ run.mjs done ─ records the result, decides whether to pause
```

## Where things are

| Folder | What it holds | Who uses it |
|--------|---------------|-------------|
| `skills/` | One folder per forge skill, a `SKILL.md` each | Claude Code |
| `agents/evaluator.md` | The read-only reviewer that runs checks in a fresh context | Claude Code |
| `scripts/run.mjs` | The run's state machine: next step, loops, pauses, switches | `/forge:run` |
| `scripts/ticket.mjs` + `scripts/trackers/` | Tickets from GitLab, GitHub, Linear, Jira or Markdown files, in one shape | `forge:intake` |
| `scripts/contract.mjs` | The requirements of a run and what each check proved | plan, checks, report |
| `scripts/workflow.mjs` | List, validate and save the project's workflows | `/forge:workflow`, install |
| `scripts/principles.mjs` | The design principles (SOLID by default) agents apply | implement, design |
| `scripts/ui.mjs` + `ui/index.html` | The web editor to draw workflows | `forge ui` |
| `scripts/lib/` | Project config, workflow rules, skill discovery, CLI helpers | scripts, hooks, CLI |
| `hooks/` | `guard.mjs` before each action, `check-edited.mjs` after each edit | Claude Code |
| `bin/forge.mjs` + `cli/` | The `forge` command: install, ui, check, doctor, add, update | the user, in a terminal |
| `templates/` | Default config, workflow templates, ticket, rule and feature templates | install, skills |

In a project, forge keeps everything in `.forge/`: `config.json`, `workflows/`, `runs/` (one folder
per ticket and workflow), and what it learns: `rules/`, `features/`, `calibration/`.

## How it learns

Every fix or review step that meets a mistake likely to come back writes it under *Lessons* in the
run's `progress.md`. `/forge:correct` gathers those lessons and the review comments the user
pastes, and turns each recurring mistake into the strongest guard that works: a lint rule, a type, a
test, a check after each edit, and only as a last resort a written rule in `.forge/rules/`. Every
later run plans, codes and verifies against those rules.

## Choices worth knowing

- **No build, one dependency.** Plain Node.js modules and a single-file web page; only the installer
  uses a library (`@clack/prompts`). Nothing to compile when forge updates.
- **Files over memory.** Everything a run knows is on disk in its folder, so a run survives the end of
  a session and anyone can read why it did what it did.
- **The user's chain, the user's rules.** forge ships templates but imposes no workflow, no tracker
  and no git policy: which commands are blocked and whether a step commits or pushes are the
  user's choices.
