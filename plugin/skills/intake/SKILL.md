---
name: intake
description: Fetch a ticket from the project's tracker (GitLab, GitHub, Linear, Jira or a markdown file), through a CLI, an API key or an MCP server, into a normalized ticket.json with human comments and linked tickets. First step of a forge run; also use alone when the user wants a ticket pulled and summarized, or wants to list the current sprint or cycle.
argument-hint: "<ticket ref> [run_dir] | list [--milestone M] [--label L] [--assignee A] [--cycle current]"
---

# forge:intake — the ticket, exactly as written

`FORGE` = `${CLAUDE_PLUGIN_ROOT}` (the forge plugin root).

Each tracker in `.forge/config.json` → `tickets.<source>.via` is reached one of three ways:
`cli` (glab, gh), `api` (key in an env var) or `mcp` (an MCP server the user connected). The source
comes from the ticket URL, from the ref format (`ABC-123` → Linear unless the project uses Jira),
or from `tickets.source`.

## Fetch

1. `node $FORGE/scripts/ticket.mjs fetch <ref> > <run_dir>/ticket.json`
   (without a run_dir, print it instead).
2. **Exit code 3 = MCP mode.** The script printed `{ "via": "mcp", "source", "ref", "mcp_server",
   "normalized_fields" }` instead of a ticket. Then:
   - find the server's tools with one ToolSearch query on `mcp_server` plus "issue" (e.g. `linear issue`,
     `gitlab issue`), and load the ones that get an issue, its comments and its relations;
   - if the server is not connected or needs authentication, stop and tell the user to connect it
     (`/mcp` in Claude Code, or the claude.ai connector settings). Do not fall back to guessing;
   - fetch the issue, its **human** comments (drop system or bot activity), oldest first, and its
     linked issues;
   - write `<run_dir>/ticket.json` with exactly the `normalized_fields`, keeping title, description and
     comments verbatim, `ref` = the ref you were given, `fetched_at` = now (ISO);
   - `node $FORGE/scripts/ticket.mjs validate <run_dir>/ticket.json` and fix until it passes.
3. Any other failure: report the exact error and what is missing (CLI not installed or not logged in,
   API key env var unset, MCP server not connected). Never reconstruct the ticket from memory or from
   the branch name.
4. Linked tickets: fetch the ones the ticket text depends on (API contract, parent story) into
   `<run_dir>/linked/<id>.json` the same way.
5. Write `<run_dir>/ticket.md`: title, link, description, then the human comments in date order.
   A later comment that changes or clarifies the description wins: mark it `(supersedes description)`.
   Keep the original wording; do not paraphrase acceptance criteria.

## List

`node $FORGE/scripts/ticket.mjs list [filters]`, or in MCP mode (exit code 3) the MCP server's list or
search tool with the same filters. Show id, title, labels, assignee. Do not pick a ticket for the user
unless asked; if asked, explain the ranking in one line per ticket.

## Sensitive data

Tickets can contain personal or customer data. Keep it in the run directory (git-ignored); never copy
it into commit messages, code comments or third-party tools.
