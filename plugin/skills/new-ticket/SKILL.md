---
name: new-ticket
description: Turn a description in words into a ticket in the project's tracker (GitLab, GitHub, Linear, Jira or a markdown file) — draft it grounded in the code (context, expected behaviour, acceptance criteria, where it lands), then create it through the access the project configured (CLI, API key or MCP) and save it in the run like forge:intake does, so later steps can work on it. Use as the first steps of a workflow that starts from a description, or when the user asks forge to write or create a ticket.
argument-hint: "draft|create <run_dir> [description]"
---

# forge:new-ticket — from a few words to a ticket

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).

Two modes, so the workflow decides whether the user reads the draft before it is created: put a
`draft` step that stops (`stop: always` or `if-questions`), then a `create` step. A single `create`
step drafts and creates in one go.

## draft

1. The description is the text after `<run_dir>` (the run's `{input}`). Read it literally; do not add
   scope it does not ask for.
2. Ground it in the code: use the code map if the step gives one, else grep. Find where the change
   would land, the existing behaviour, and related tickets if the tracker lists them
   (`node $FORGE/scripts/ticket.mjs list`, filtered by a keyword when the tracker supports it).
3. Write `<run_dir>/draft.md` in `project.report_language`, in the shape the project's tickets use
   (look at two recent ones with `ticket.mjs list` and `fetch` if unsure):

   ```
   # <title: what changes for the user, one line>

   ## Context
   <why, what happens today>

   ## Expected
   <the behaviour wanted>

   ## Acceptance criteria
   - [ ] <observable, testable>

   ## Technical notes
   <where it lands: file:line, modules, risks; omit if the tracker's tickets do not have this part>
   ```

4. Anything only the user can decide (scope, behaviour in an edge case, priority): write it in
   `<run_dir>/questions.md`, one numbered question each, and say so. Never guess a business rule.

## create

1. No `<run_dir>/draft.md` yet: run the draft first. With `decisions.md` in the run, apply the answers
   to the draft before creating.
2. Create the ticket the way `.forge/config.json` → `tickets.source` and `tickets.<source>.via` say:
   - `cli`: `glab issue create --title "<title>" --description "$(cat <body file>)"` (GitLab) or
     `gh issue create --title "<title>" --body-file <body file>` (GitHub), plus the labels, milestone or
     assignee the description or the notes of the step ask for;
   - `api`: the tracker's create endpoint with the key in the env var the config names (GitLab
     `POST /projects/:id/issues`, GitHub `POST /repos/{owner}/{repo}/issues`, Linear `issueCreate`,
     Jira `POST /rest/api/3/issue` in the configured project);
   - `mcp`: the MCP server's create tool (find it with one ToolSearch on the server name plus
     "create issue"); not connected → stop and tell the user to connect it;
   - `file`: write `<tickets.file.dir>/<next number>-<slug>.md` from the draft.
   Any failure: report the exact error. Never pretend the ticket exists.
3. Save it as forge:intake would: `node $FORGE/scripts/ticket.mjs fetch <new ticket url or ref> >
   <run_dir>/ticket.json` (MCP mode, exit code 3: write and `validate` it as forge:intake explains),
   then `<run_dir>/ticket.md` with title, link and description.
4. Answer with the ticket's link and title. Later steps of the workflow read `ticket.md` like any
   ticket; a special case that switches to another workflow carries the new ticket, not the description.

## Sensitive data

A description can contain personal or customer data. It goes into the tracker only as the user wrote
it; never add data from the code, logs or the database to the ticket.
