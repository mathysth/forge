<h1 align="center">forge</h1>

<p align="center"><b>Automate your AI coding workflow, and make it better with every ticket.</b></p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#your-first-run">First run</a> ·
  <a href="#common-commands">Commands</a> ·
  <a href="docs/reference.md">Full reference</a>
</p>

---

forge is a Claude Code plugin with a web app to **automate** the way you work with AI on tickets, and to **improve** it run after run.

You already have a way of shipping a ticket: read it, code it, check it matches what was asked, get it reviewed, fix what's wrong, test it in the browser. forge lets you draw that chain once, then hand it any ticket:

```
/forge:run 123
```

Claude Code goes through every step in order, sends the reviews to fresh agents that never saw the code being written, loops back to fix what failed (twice at most, or whatever you set), and stops with a report. Then you commit, or a ship step does it if you put one in your workflow: commit, push, merge request, with or without your go first. Your call.

Every run leaves traces: checks that failed, questions you answered, lessons a step wrote down. forge reads them, spots what keeps coming back and turns it into rules the next runs follow. You see all of it, and can change it, in the app.

## See it in action

<p align="center">
  <img src="docs/images/editor.png" alt="The forge workflow editor" width="900">
  <br><em>Draw the workflow: steps in the middle, the fix that runs when a check fails on the right (and how many times it may retry), a special case on the left.</em>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/step.png" alt="Step settings: who runs it, which model, which agent"><br><em>Tune each step: your session or a fresh agent, the model and version, the effort, the agent. Read any skill or agent before using it.</em></td>
    <td width="50%"><img src="docs/images/run.png" alt="A run: steps, checks, files and what forge learns from it"><br><em>Follow a run: each step and its verdict, the reports of every round, what must be true, and what forge learns from it. Archive or delete it when done.</em></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/images/learning.png" alt="The Learning page: rules forge follows and what keeps coming back" width="900"><br><em>See what forge learned: the rules it follows, and what came back across tickets. Turn a pattern into a rule in one click, or edit and delete any rule.</em></td>
  </tr>
</table>

## What it does

| | |
|---|---|
| **Runs your chain, not ours** | Use any skill as a step: forge's, your own `/ticket` or `/review`, another plugin's. |
| **Honest reviews** | Checks run in a fresh agent that only sees the ticket and the diff, so it judges the result, not the effort. |
| **Fixes, then re-checks** | A failed check sends its report to a fix step, then runs again. You set the maximum, so it never loops forever. |
| **Handles the odd ticket** | "If it's a backend ticket, switch to my backend workflow, in the backend repo, but ask me first." Written in plain words. |
| **Leaves your checkout alone** | Optional: each ticket gets its own git worktree in `.forge/worktrees/`, with your `.env` and dependencies. Run several tickets side by side. |
| **Git your way** | You pick at install which git commands agents may never run (force push, `reset --hard`, `rebase`… are suggested). Commit and push happen only if your workflow has a ship step. Your linters run after every edit. |
| **Works with your tracker** | GitLab, GitHub, Linear, Jira, or plain markdown files. |
| **Learns, and shows you what** | Recurring mistakes and answers become rules in `.forge/rules/`. The Learning page lists them; write, edit or delete them in a rich editor. |
| **Reads less, spends less** | With [Graphify](https://github.com/safishamsi/graphify) installed, forge maps your code once, locally. forge keeps it up to date and hands it to every step, your own skills included (turn it off per step), which asks that map what to open instead of reading whole folders, so it finds the right files faster and uses fewer tokens. |
| **Your design principles** | SOLID by default. Add your own or adapt forge's in Settings: Claude follows them and the design review checks them. |

## It gets better the more you use it

forge keeps what it learns about your project in `.forge/`, and every run reads it before working:

1. **During a run**, the fix and review steps note each mistake likely to happen again under *Lessons* in the run's `progress.md`.
2. **At the end of each run**, a fresh agent looks across your runs for what came back twice or more: a question you answered the same way, a check that failed the same way, a lesson. It writes it in `.forge/rules/` and tells you in a few lines; a lint rule, a test or a hook stays a proposal for you to accept. Turn it off with `learn.auto: false`.
3. **`/forge:correct`** does the same by hand: it gathers those lessons, plus review comments you paste, and turns each recurring mistake into the strongest guard that works: a lint rule, a type, a test, a check after each edit, and only as a last resort a written rule in `.forge/rules/`.
4. **The next runs** plan, code and verify against those rules, and apply your usual answers instead of asking again. The mistake is caught, or cannot be written at all.

Two more things grow with use: **`.forge/features/`**, a map of how to reach and drive each screen of your app, so browser checks stop searching for it (`/forge:features`), and **`.forge/calibration/`**, examples of what your project counts as a pass or a fail, so reviews judge like your team.

Run `/forge:correct recent` every week or so: the more tickets go through forge, the fewer mistakes come back. The **Learning** page of `forge ui` shows where it stands: the rules forge follows, what keeps coming back and which runs it has not read yet. From there, **Ask forge** copies the `/forge:correct` command for a pattern, and **Write it myself** opens the rule editor.

## When to reach for forge

| You want to… | Type |
|--------------|------|
| ship a ticket end to end | `/forge:run 123` |
| process a colleague's review comments on a merge request | `/forge:run !456` (with a workflow set to start from a merge request) |
| pick up a run where it stopped | `/forge:run 123` again |
| see where a run is | `/forge:run status 123` |
| change how forge works on your project | `forge ui` |
| write and create a ticket from a few words | `/forge:run "what it is about"` (with a workflow set to start from a description, e.g. the *new ticket* template) |
| understand why a colleague found blocking issues forge's reviews passed | a `forge:retro` step first in your merge-request workflow |
| stop a mistake from happening twice | `/forge:correct` |

## Install

In the project you want to equip:

```bash
npx github:mathysth/forge install
```

That's it. forge looks at your project, shows what it found (tracker, base branch, lint, dev URL) and asks if that's right. Then it adds the plugin to Claude Code and lets you pick a starting workflow.

<details>
<summary>Other ways to install</summary>

```bash
npx github:mathysth/forge install --yes   # take what it detected, no questions
npm install -g github:mathysth/forge      # get the `forge` command for good
```

Plugin only, from inside Claude Code:

```
/plugin marketplace add mathysth/forge
/plugin install forge@forge
```

Then `/forge:init` in your project.
</details>

You need Node 18+, git and Claude Code. Your tracker's CLI (`glab`, `gh`), API key or MCP server, as you prefer. Recommended: Graphify (`uv tool install graphifyy`) for the code map. `forge doctor` tells you what's missing.

## Your first run

1. **Draw your workflow.** `forge ui` opens the app in your browser (it runs in Docker). Start from a template or add steps with **+**, then on a check choose **if it fails…** and the step that fixes it. The same app shows your runs, what forge learned, your tracker connections and the project settings.
2. **Run a ticket.** In Claude Code: `/forge:run 123`.
3. **Answer if asked, then review.** forge pauses for questions it can't decide alone, and at the end with `final.md`: what was done, the evidence, how to test it by hand, a commit message.

## Common commands

```bash
forge install            # set up forge in this project
forge ui                 # workflows, runs, learning, connections and settings in the browser
forge check              # validate the config and every workflow
forge doctor             # which tools forge can use here
forge add flow.json      # install a workflow a colleague exported
forge update             # get the latest forge
```

```
/forge:run 123                     # run the workflow on ticket 123
/forge:run ABC-42                  # a Linear or Jira key works too, so does a URL
/forge:run !456                    # a merge request: uses your workflow that starts from a merge request
/forge:run 123 --workflow hotfix   # pick a workflow by name
/forge:run 123 --base release/2.3  # this ticket starts from another branch
/forge:workflow                    # build a workflow by just describing it
/forge:correct                     # turn a mistake into a rule that's enforced
```

> [!TIP]
> Not sure what a skill does before adding it? Open it from the skill picker or the Skills page to read it.

## What forge adds to your project

```
.forge/
  config.json      what install detected: tracker, branches, checks
  workflows/       your workflows, one file each
  runs/            one folder per ticket: the ticket, reports, final.md
  rules/           what forge learned: one rule per file, read by every run
  principles/      your own design principles, if you add some
  worktrees/       one checkout per ticket, if you turned worktrees on
```

By default it stays on your machine (git-excluded); `forge install` can also set it up to be shared with your team.

## Something's off?

| | |
|---|---|
| `forge ui` cannot start Docker | Start Docker, or build the app once (`npm ci && npm run build` in `app/`) and run `forge ui --no-docker`. |
| `no .forge/config.json found` | Run `forge install` at the root of the project. |
| `several workflows start from a ticket` | Add `--workflow <name>`, or mark one as default in the editor. |
| A tool seems missing | `forge doctor` |

## Learn more

[docs/architecture.md](docs/architecture.md) explains how forge works inside, in one page. [docs/reference.md](docs/reference.md) has everything else: the workflow format, placeholders, special cases, trackers, every config key, the guardrails and the scripts behind it all.

forge borrows ideas from:

- Anthropic's engineering posts [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) and [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps);
- Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack);
- and it can use [Graphify](https://github.com/safishamsi/graphify) to give agents a map of your code.
