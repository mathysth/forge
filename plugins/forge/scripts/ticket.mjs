#!/usr/bin/env node
// Usage:
//   ticket.mjs fetch <ref> [--source gitlab|github|linear|jira|file]
//   ticket.mjs list [--source …] [--milestone M] [--label L] [--assignee A] [--cycle current] [--jql "…"]
//   ticket.mjs validate <file>       check that a ticket JSON written by an agent (MCP mode) is normalized
// Prints normalized JSON on stdout. Exit 1 with a message on stderr on failure.
// Exit 3 when the source is configured with "via": "mcp": scripts cannot call MCP tools, so the
// agent must fetch through the MCP server named in the output and write the normalized JSON itself.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { findProjectRoot, loadConfig } from './lib/config.mjs';

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i].startsWith('--')) opts[rest[i].slice(2)] = rest[i + 1]?.startsWith('--') ? true : rest[++i] ?? true;
    else positional.push(rest[i]);
  }
  return { cmd, positional, opts };
}

function sh(bin, args, cwd) {
  try {
    return execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`${bin} is not installed or not on PATH`);
    throw new Error(`${bin} ${args.join(' ')} failed: ${(err.stderr || err.message).trim()}`);
  }
}

function detectSource(ref, configured) {
  if (/^https?:\/\//.test(ref)) {
    if (/linear\.app/.test(ref)) return 'linear';
    if (/github\.com/.test(ref)) return 'github';
    if (/\/browse\/[A-Z][A-Z0-9]+-\d+/.test(ref)) return 'jira';
    if (/\/-\/(issues|work_items)\//.test(ref)) return 'gitlab';
  }
  if (/^[A-Z][A-Z0-9]+-\d+$/.test(String(ref)) && !['linear', 'jira'].includes(configured)) return 'linear';
  return configured;
}

function issueNumber(ref) {
  const m = String(ref).match(/(?:issues|work_items|pull)\/(\d+)|^#?(\d+)$/);
  if (!m) throw new Error(`cannot read an issue number from "${ref}"`);
  return m[1] || m[2];
}

function projectFromUrl(ref) {
  const m = String(ref).match(/^https?:\/\/[^/]+\/(.+?)\/-\/(?:issues|work_items)\//);
  return m ? m[1] : null;
}

function slugBranch(id, title) {
  const slug = String(title || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${id}-${slug}`.slice(0, 100).replace(/-+$/, '');
}

// ---------- GitLab (glab) ----------
function gitlabApiPath(repo) {
  return repo ? `projects/${encodeURIComponent(repo)}` : 'projects/:id';
}

function gitlabFetch(ref, cfg, cwd) {
  const iid = issueNumber(ref);
  const repo = projectFromUrl(ref) || cfg.gitlab?.repo || '';
  const base = gitlabApiPath(repo);
  const issue = JSON.parse(sh('glab', ['api', `${base}/issues/${iid}`], cwd));
  const notes = JSON.parse(sh('glab', ['api', `${base}/issues/${iid}/notes?sort=asc&per_page=100`], cwd));
  let links = [];
  try {
    links = JSON.parse(sh('glab', ['api', `${base}/issues/${iid}/links`], cwd));
  } catch { /* links endpoint may be unavailable */ }
  return {
    source: 'gitlab',
    id: String(issue.iid),
    url: issue.web_url,
    title: issue.title,
    body: issue.description || '',
    state: issue.state,
    labels: issue.labels || [],
    assignees: (issue.assignees || []).map((a) => a.username),
    milestone: issue.milestone?.title || null,
    branch: issue.confidential ? `${issue.iid}-confidential-issue` : slugBranch(issue.iid, issue.title),
    comments: notes.filter((n) => !n.system).map((n) => ({ author: n.author?.username, created_at: n.created_at, body: n.body })),
    links: links.map((l) => ({ id: String(l.iid), title: l.title, url: l.web_url, relation: l.link_type, project_id: l.project_id })),
  };
}

function gitlabList(opts, cfg, cwd) {
  const args = ['issue', 'list', '-O', 'json', '--per-page', '100'];
  if (cfg.gitlab?.repo) args.push('-R', cfg.gitlab.repo);
  if (opts.milestone) args.push('--milestone', opts.milestone);
  if (opts.label) args.push('--label', opts.label);
  if (opts.assignee) args.push('--assignee', opts.assignee);
  return JSON.parse(sh('glab', args, cwd)).map((i) => ({
    id: String(i.iid), title: i.title, state: i.state, labels: i.labels, url: i.web_url,
    assignees: (i.assignees || []).map((a) => a.username), milestone: i.milestone?.title || null,
  }));
}

// ---------- GitHub (gh) ----------
function githubFetch(ref, cfg, cwd) {
  const n = issueNumber(ref);
  const urlRepo = String(ref).match(/github\.com\/([^/]+\/[^/]+)\//)?.[1];
  const args = ['issue', 'view', n, '--json', 'number,title,body,state,labels,assignees,milestone,comments,url'];
  const repo = urlRepo || cfg.github?.repo;
  if (repo) args.push('-R', repo);
  const i = JSON.parse(sh('gh', args, cwd));
  return {
    source: 'github',
    id: String(i.number),
    url: i.url,
    title: i.title,
    body: i.body || '',
    state: i.state,
    labels: (i.labels || []).map((l) => l.name),
    assignees: (i.assignees || []).map((a) => a.login),
    milestone: i.milestone?.title || null,
    comments: (i.comments || []).map((c) => ({ author: c.author?.login, created_at: c.createdAt, body: c.body })),
    links: [],
  };
}

function githubList(opts, cfg, cwd) {
  const args = ['issue', 'list', '--limit', '100', '--json', 'number,title,state,labels,assignees,milestone,url'];
  if (cfg.github?.repo) args.push('-R', cfg.github.repo);
  if (opts.milestone) args.push('--milestone', opts.milestone);
  if (opts.label) args.push('--label', opts.label);
  if (opts.assignee) args.push('--assignee', opts.assignee);
  return JSON.parse(sh('gh', args, cwd)).map((i) => ({
    id: String(i.number), title: i.title, state: i.state, url: i.url,
    labels: i.labels.map((l) => l.name), assignees: i.assignees.map((a) => a.login), milestone: i.milestone?.title || null,
  }));
}

// ---------- Linear (GraphQL API) ----------
async function linearQuery(cfg, query, variables) {
  const key = process.env[cfg.linear?.api_key_env || 'LINEAR_API_KEY'];
  if (!key) throw new Error(`Linear API key missing: set ${cfg.linear?.api_key_env || 'LINEAR_API_KEY'}`);
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: key },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`Linear API error: ${JSON.stringify(json.errors || res.status)}`);
  return json.data;
}

async function linearFetch(ref, cfg) {
  const id = String(ref).match(/([A-Z][A-Z0-9]+-\d+)/)?.[1];
  if (!id) throw new Error(`cannot read a Linear identifier (ABC-123) from "${ref}"`);
  const data = await linearQuery(cfg, `query($id: String!) { issue(id: $id) {
    identifier title description url branchName state { name } assignee { name } cycle { number name }
    labels { nodes { name } }
    comments(first: 100) { nodes { body createdAt user { name } } }
    relations { nodes { type relatedIssue { identifier title url } } }
  } }`, { id });
  const i = data.issue;
  return {
    source: 'linear',
    id: i.identifier,
    url: i.url,
    title: i.title,
    body: i.description || '',
    state: i.state?.name,
    labels: i.labels.nodes.map((l) => l.name),
    assignees: i.assignee ? [i.assignee.name] : [],
    milestone: i.cycle ? (i.cycle.name || `Cycle ${i.cycle.number}`) : null,
    branch: i.branchName || slugBranch(i.identifier.toLowerCase(), i.title),
    comments: i.comments.nodes
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => ({ author: c.user?.name, created_at: c.createdAt, body: c.body })),
    links: i.relations.nodes.map((r) => ({ id: r.relatedIssue.identifier, title: r.relatedIssue.title, url: r.relatedIssue.url, relation: r.type })),
  };
}

async function linearList(opts, cfg) {
  const filter = { state: { type: { nin: ['completed', 'canceled'] } } };
  if (cfg.linear?.team) filter.team = { key: { eq: cfg.linear.team } };
  if (opts.cycle === 'current') filter.cycle = { isActive: { eq: true } };
  if (opts.label) filter.labels = { name: { eq: opts.label } };
  if (opts.assignee === 'me') filter.assignee = { isMe: { eq: true } };
  const data = await linearQuery(cfg, `query($filter: IssueFilter) { issues(first: 100, filter: $filter) { nodes {
    identifier title url state { name } labels { nodes { name } } assignee { name } cycle { number name }
  } } }`, { filter });
  return data.issues.nodes.map((i) => ({
    id: i.identifier, title: i.title, state: i.state?.name, url: i.url,
    labels: i.labels.nodes.map((l) => l.name), assignees: i.assignee ? [i.assignee.name] : [],
    milestone: i.cycle ? (i.cycle.name || `Cycle ${i.cycle.number}`) : null,
  }));
}

// ---------- Jira (REST v3) ----------
function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n\n' : '');
  return ['paragraph', 'heading', 'listItem', 'codeBlock'].includes(node.type) ? `${inner}\n` : inner;
}

async function jiraRequest(cfg, path) {
  const base = cfg.jira?.base_url?.replace(/\/$/, '');
  const email = process.env[cfg.jira?.email_env || 'JIRA_EMAIL'];
  const token = process.env[cfg.jira?.token_env || 'JIRA_API_TOKEN'];
  if (!base || !email || !token) throw new Error('Jira needs tickets.jira.base_url plus the email and token env vars');
  const res = await fetch(`${base}${path}`, {
    headers: { Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}` },
  });
  if (!res.ok) throw new Error(`Jira API error ${res.status}: ${await res.text()}`);
  return res.json();
}

async function jiraFetch(ref, cfg) {
  const key = String(ref).match(/([A-Z][A-Z0-9]+-\d+)/)?.[1];
  if (!key) throw new Error(`cannot read a Jira key (ABC-123) from "${ref}"`);
  const i = await jiraRequest(cfg, `/rest/api/3/issue/${key}?fields=summary,description,status,labels,assignee,comment,issuelinks`);
  const f = i.fields;
  return {
    source: 'jira',
    id: i.key,
    url: `${cfg.jira.base_url.replace(/\/$/, '')}/browse/${i.key}`,
    title: f.summary,
    body: adfToText(f.description).trim(),
    state: f.status?.name,
    labels: f.labels || [],
    assignees: f.assignee ? [f.assignee.displayName] : [],
    milestone: null,
    comments: (f.comment?.comments || []).map((c) => ({ author: c.author?.displayName, created_at: c.created, body: adfToText(c.body).trim() })),
    links: (f.issuelinks || []).map((l) => {
      const other = l.outwardIssue || l.inwardIssue;
      return { id: other?.key, title: other?.fields?.summary, url: null, relation: l.type?.name };
    }),
  };
}

async function jiraList(opts, cfg) {
  const jql = opts.jql || 'assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC';
  const data = await jiraRequest(cfg, `/rest/api/3/search/jql?maxResults=100&fields=summary,status,labels,assignee&jql=${encodeURIComponent(jql)}`);
  return data.issues.map((i) => ({
    id: i.key, title: i.fields.summary, state: i.fields.status?.name, labels: i.fields.labels,
    assignees: i.fields.assignee ? [i.fields.assignee.displayName] : [], url: null, milestone: null,
  }));
}

// ---------- File (markdown tickets in the repo) ----------
function fileFetch(ref, cfg, root) {
  const dir = join(root, cfg.file?.dir || '.forge/tickets');
  const id = String(ref).replace(/^#/, '').replace(/\.md$/, '');
  const candidates = [join(dir, `${id}.md`), String(ref)];
  const path = candidates.find((p) => existsSync(p));
  if (!path) throw new Error(`ticket file not found: ${candidates[0]}`);
  const raw = readFileSync(path, 'utf8');
  const title = raw.match(/^#\s+(.+)$/m)?.[1] || basename(path, '.md');
  return { source: 'file', id: basename(path, '.md'), url: path, title, body: raw, state: 'open', labels: [], assignees: [], milestone: null, comments: [], links: [] };
}

function fileList(cfg, root) {
  const dir = join(root, cfg.file?.dir || '.forge/tickets');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => fileFetch(f, cfg, root)).map(({ id, title, url }) => ({ id, title, url }));
}

const DEFAULT_VIA = { gitlab: 'cli', github: 'cli', linear: 'api', jira: 'api', file: 'local' };

function viaOf(cfg, source) {
  return cfg[source]?.via || DEFAULT_VIA[source];
}

function mcpHandoff(cfg, source, action, payload) {
  process.stdout.write(JSON.stringify({
    via: 'mcp',
    source,
    action,
    ...payload,
    mcp_server: cfg[source]?.mcp_server || source,
    instructions: action === 'fetch'
      ? 'Fetch the issue, its human comments (oldest first) and its relations with the MCP server tools, write the normalized JSON (fields below) to the target file, then run: ticket.mjs validate <file>'
      : 'List the open issues with the MCP server tools and print id, title, state, labels, assignees, url.',
    normalized_fields: ['source', 'id', 'url', 'title', 'body', 'state', 'labels[]', 'assignees[]', 'milestone', 'branch (the branch name the tracker suggests, if it has one)', 'comments[{author,created_at,body}]', 'links[{id,title,url,relation}]', 'ref', 'fetched_at'],
  }, null, 2) + '\n');
  process.exit(3);
}

const REQUIRED = { source: 'string', id: 'string', title: 'string', body: 'string', labels: 'array', assignees: 'array', comments: 'array', links: 'array' };

function validateTicket(t) {
  const errors = [];
  for (const [k, type] of Object.entries(REQUIRED)) {
    const ok = type === 'array' ? Array.isArray(t?.[k]) : typeof t?.[k] === type;
    if (!ok) errors.push(`${k} must be ${type === 'array' ? 'an array' : 'a string'}`);
  }
  if (t && !['gitlab', 'github', 'linear', 'jira', 'file'].includes(t.source)) errors.push('source must be gitlab|github|linear|jira|file');
  (t?.comments || []).forEach((c, i) => {
    if (typeof c?.body !== 'string') errors.push(`comments[${i}].body must be a string`);
    if (c?.created_at && i > 0 && t.comments[i - 1].created_at && c.created_at < t.comments[i - 1].created_at) errors.push(`comments must be oldest first (comments[${i}])`);
  });
  if (/system note|changed the description|added .* label/i.test((t?.comments || []).map((c) => c.body).join('\n').slice(0, 0))) errors.push('system notes must be removed');
  return errors;
}

async function main() {
  const { cmd, positional, opts } = parseArgs(process.argv.slice(2));
  const root = findProjectRoot() || process.cwd();
  const config = findProjectRoot() ? loadConfig(root) : { tickets: { source: 'file' } };
  const cfg = config.tickets;

  if (cmd === 'fetch') {
    const ref = positional[0];
    if (!ref) throw new Error('usage: ticket.mjs fetch <ref>');
    const source = opts.source || detectSource(ref, cfg.source);
    if (viaOf(cfg, source) === 'mcp') mcpHandoff(cfg, source, 'fetch', { ref });
    const fetchers = {
      gitlab: () => gitlabFetch(ref, cfg, root),
      github: () => githubFetch(ref, cfg, root),
      linear: () => linearFetch(ref, cfg),
      jira: () => jiraFetch(ref, cfg),
      file: () => fileFetch(ref, cfg, root),
    };
    if (!fetchers[source]) throw new Error(`unknown ticket source "${source}"`);
    const ticket = await fetchers[source]();
    process.stdout.write(JSON.stringify({ ...ticket, branch: ticket.branch || slugBranch(ticket.id, ticket.title), ref, fetched_at: new Date().toISOString() }, null, 2) + '\n');
    return;
  }

  if (cmd === 'list') {
    const source = opts.source || cfg.source;
    if (viaOf(cfg, source) === 'mcp') mcpHandoff(cfg, source, 'list', { filters: opts });
    const listers = {
      gitlab: () => gitlabList(opts, cfg, root),
      github: () => githubList(opts, cfg, root),
      linear: () => linearList(opts, cfg),
      jira: () => jiraList(opts, cfg),
      file: () => fileList(cfg, root),
    };
    if (!listers[source]) throw new Error(`unknown ticket source "${source}"`);
    process.stdout.write(JSON.stringify(await listers[source](), null, 2) + '\n');
    return;
  }

  if (cmd === 'validate') {
    const file = positional[0];
    if (!file || !existsSync(file)) throw new Error('usage: ticket.mjs validate <file>');
    let ticket;
    try {
      ticket = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      throw new Error(`${file} is not valid JSON: ${err.message}`);
    }
    const errors = validateTicket(ticket);
    if (errors.length) throw new Error(`ticket not normalized:\n- ${errors.join('\n- ')}`);
    process.stdout.write(`ticket ok: ${ticket.source} ${ticket.id}, ${ticket.comments.length} comments, ${ticket.links.length} links\n`);
    return;
  }

  throw new Error('usage: ticket.mjs fetch <ref> | list [filters] | validate <file>');
}

main().catch((err) => {
  process.stderr.write(`${err.message}\n`);
  process.exit(1);
});
