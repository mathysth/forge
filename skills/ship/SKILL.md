---
name: ship
description: Commit the change of a forge run with the report's suggested message, push its branch and, when the workflow asks for it with --mr, open the merge request. Use as the step after the report in a forge workflow, or when the user asks forge to commit, push or open the merge request of a run.
argument-hint: "<run_dir> [--mr]"
---

# forge:ship — commit, push, and open the merge request if asked

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).
Inputs: `<run_dir>/final.md`, `<run_dir>/state.json`, `.forge/config.json`, `git status`.
The workflow decides when this runs: a step that stops before it means the user approves first, no
stop means they chose to ship without approving. Either way, run it when the workflow reaches it.

1. **Guard.** If `git.blocked` in `.forge/config.json` contains `commit` or `push` on its own, the
   user chose to keep agents from it: stop, say which one is blocked and that they can remove it from
   that list or run the command themselves. Do not try another way.
2. **Branch.** The base is `base` in `state.json`, else `branch.base`. Refuse on the base branch and
   on a detached HEAD: say so and stop.
3. **Stage** only the files of the change: those listed under Changes in `final.md`, checked against
   `git status --short`. Never `git add -A` or `git add .`. Never stage `.forge/runs/`, generated
   files, secrets or unrelated changes; list what you left out.
4. **Commit** with the suggested commit message of `final.md`, following the project's rules
   (`.forge/rules/`, `CLAUDE.md`) for format and language. Never `--amend`, never `--no-verify`. If a
   hook fails, fix what it reports when it is inside the change, otherwise stop and show its output.
5. **Push** with `git push -u origin <branch>`. Never force. Rejected (the branch moved on origin):
   stop and tell the user.
6. **Merge request**, only when the args contain `--mr`: with `tickets.source` `gitlab` use
   `glab mr create`, with `github` use `gh pr create`; otherwise from the `origin` host. Target the
   base, title the commit message, description: the ticket link and the Manual test section of
   `final.md`. If one already exists for the branch, do not create another: give its link.
7. Append to `final.md` a **Shipped** section: commit hash, branch, merge request link or the URL to
   create it that the push printed. Tell the user the same in two lines.
