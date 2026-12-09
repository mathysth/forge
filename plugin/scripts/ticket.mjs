#!/usr/bin/env node
// ticket.mjs: read tickets from the project's tracker, whatever it is, in one normalized shape.
// Called by the /forge:intake skill, which saves the result as <run_dir>/ticket.json for every later
// step. Each tracker lives in scripts/trackers/<name>.mjs and exports fetchTicket and listTickets.
//
// Commands:
//   ticket.mjs fetch <ref> [--source gitlab|github|linear|jira|file]
//       One ticket with its human comments (oldest first) and linked tickets. <ref> is a number, a key
//       (ABC-12) or a URL; the URL picks the tracker by itself.
//   ticket.mjs list [--source …] [--milestone M] [--label L] [--assignee A] [--cycle current] [--jql "…"]
//       Open tickets, e.g. the current sprint or cycle.
//   ticket.mjs validate <file>
//       Check a ticket JSON written by the agent itself (MCP mode, below).
//
// Output: JSON on stdout. Exit 1 with a message on stderr on failure. Exit 3 when the tracker is set
// to "via": "mcp": a script cannot call an MCP server, so it prints what the agent must fetch with the
// MCP tools and the shape to write; the agent then runs `validate` on its file.
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs, printJson } from './lib/cli.mjs';
import { findProjectRoot, loadConfig } from './lib/config.mjs';
import * as file from './trackers/file.mjs';
import * as github from './trackers/github.mjs';
import * as gitlab from './trackers/gitlab.mjs';
import * as jira from './trackers/jira.mjs';
import * as linear from './trackers/linear.mjs';
import { slugBranch } from './trackers/common.mjs';

const TRACKERS = { gitlab, github, linear, jira, file };
const DEFAULT_VIA = { gitlab: 'cli', github: 'cli', linear: 'api', jira: 'api', file: 'local' };

// The fields every ticket has, whatever its tracker.
const REQUIRED = { source: 'string', id: 'string', title: 'string', body: 'string', labels: 'array', assignees: 'array', comments: 'array', links: 'array' };
const NORMALIZED_FIELDS = ['source', 'id', 'url', 'title', 'body', 'state', 'labels[]', 'assignees[]', 'milestone', 'branch (the branch name the tracker suggests, if it has one)', 'comments[{author,created_at,body}]', 'links[{id,title,url,relation}]', 'ref', 'fetched_at'];

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

async function cmdFetch(ref, opts, cfg, root) {
  if (!ref) throw new Error('usage: ticket.mjs fetch <ref>');
  const source = opts.source || sourceOf(ref, cfg.source);
  if (viaOf(cfg, source) === 'mcp') handOverToAgent(cfg, source, 'fetch', { ref });
  const ticket = await trackerOf(source).fetchTicket(ref, cfg, root);
  printJson({ ...ticket, branch: ticket.branch || slugBranch(ticket.id, ticket.title), ref, fetched_at: new Date().toISOString() });
}

async function cmdList(opts, cfg, root) {
  const source = opts.source || cfg.source;
  if (viaOf(cfg, source) === 'mcp') handOverToAgent(cfg, source, 'list', { filters: opts });
  printJson(await trackerOf(source).listTickets(opts, cfg, root));
}

function cmdValidate(path) {
  if (!path || !existsSync(path)) throw new Error('usage: ticket.mjs validate <file>');
  let ticket;
  try {
    ticket = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`${path} is not valid JSON: ${err.message}`);
  }
  const errors = ticketErrors(ticket);
  if (errors.length) throw new Error(`ticket not normalized:\n- ${errors.join('\n- ')}`);
  process.stdout.write(`ticket ok: ${ticket.source} ${ticket.id}, ${ticket.comments.length} comments, ${ticket.links.length} links\n`);
}

// ---------------------------------------------------------------------------------------------
// Which tracker, and how
// ---------------------------------------------------------------------------------------------

// A URL names its tracker. A bare key (ABC-12) is Linear's unless the project uses Jira.
// Anything else goes to the project's tracker (tickets.source).
function sourceOf(ref, configured) {
  if (/^https?:\/\//.test(ref)) {
    if (/linear\.app/.test(ref)) return 'linear';
    if (/github\.com/.test(ref)) return 'github';
    if (/\/browse\/[A-Z][A-Z0-9]+-\d+/.test(ref)) return 'jira';
    if (/\/-\/(issues|work_items)\//.test(ref)) return 'gitlab';
  }
  if (/^[A-Z][A-Z0-9]+-\d+$/.test(String(ref)) && !['linear', 'jira'].includes(configured)) return 'linear';
  return configured;
}

function trackerOf(source) {
  if (!TRACKERS[source]) throw new Error(`unknown ticket source "${source}"`);
  return TRACKERS[source];
}

// cli, api, mcp or local, from tickets.<source>.via.
const viaOf = (cfg, source) => cfg[source]?.via || DEFAULT_VIA[source];

function handOverToAgent(cfg, source, action, payload) {
  printJson({
    via: 'mcp',
    source,
    action,
    ...payload,
    mcp_server: cfg[source]?.mcp_server || source,
    instructions: action === 'fetch'
      ? 'Fetch the issue, its human comments (oldest first) and its relations with the MCP server tools, write the normalized JSON (fields below) to the target file, then run: ticket.mjs validate <file>'
      : 'List the open issues with the MCP server tools and print id, title, state, labels, assignees, url.',
    normalized_fields: NORMALIZED_FIELDS,
  });
  process.exit(3);
}

function ticketErrors(ticket) {
  const errors = [];
  for (const [field, type] of Object.entries(REQUIRED)) {
    const valid = type === 'array' ? Array.isArray(ticket?.[field]) : typeof ticket?.[field] === type;
    if (!valid) errors.push(`${field} must be ${type === 'array' ? 'an array' : 'a string'}`);
  }
  if (ticket && !Object.keys(TRACKERS).includes(ticket.source)) errors.push('source must be gitlab|github|linear|jira|file');
  (ticket?.comments || []).forEach((comment, i) => {
    if (typeof comment?.body !== 'string') errors.push(`comments[${i}].body must be a string`);
    const previous = ticket.comments[i - 1];
    if (comment?.created_at && i > 0 && previous.created_at && comment.created_at < previous.created_at) errors.push(`comments must be oldest first (comments[${i}])`);
  });
  return errors;
}

// ---------------------------------------------------------------------------------------------

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positional, opts } = parseArgs(rest);
  const root = findProjectRoot() || process.cwd();
  const cfg = findProjectRoot() ? loadConfig(root).tickets : { source: 'file' };

  switch (command) {
    case 'fetch': return cmdFetch(positional[0], opts, cfg, root);
    case 'list': return cmdList(opts, cfg, root);
    case 'validate': return cmdValidate(positional[0]);
    default: throw new Error('usage: ticket.mjs fetch <ref> | list [filters] | validate <file>');
  }
}

main().catch((err) => {
  process.stderr.write(`${err.message}\n`);
  process.exit(1);
});
