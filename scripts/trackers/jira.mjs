// Jira Cloud, through its REST API v3 with an email and an API token (env vars tickets.jira.email_env
// and tickets.jira.token_env) at tickets.jira.base_url.
import { issueKey } from './common.mjs';

export async function fetchTicket(ref, cfg) {
  const key = issueKey(ref);
  if (!key) throw new Error(`cannot read a Jira key (ABC-123) from "${ref}"`);
  const issue = await request(cfg, `/rest/api/3/issue/${key}?fields=summary,description,status,labels,assignee,comment,issuelinks`);
  const f = issue.fields;
  return {
    source: 'jira',
    id: issue.key,
    url: `${baseUrl(cfg)}/browse/${issue.key}`,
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

// --jql to filter; by default my open issues, highest priority first.
export async function listTickets(opts, cfg) {
  const jql = opts.jql || 'assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC';
  const data = await request(cfg, `/rest/api/3/search/jql?maxResults=100&fields=summary,status,labels,assignee&jql=${encodeURIComponent(jql)}`);
  return data.issues.map((i) => ({
    id: i.key, title: i.fields.summary, state: i.fields.status?.name, labels: i.fields.labels,
    assignees: i.fields.assignee ? [i.fields.assignee.displayName] : [], url: null, milestone: null,
  }));
}

const baseUrl = (cfg) => cfg.jira?.base_url?.replace(/\/$/, '');

async function request(cfg, path) {
  const email = process.env[cfg.jira?.email_env || 'JIRA_EMAIL'];
  const token = process.env[cfg.jira?.token_env || 'JIRA_API_TOKEN'];
  if (!baseUrl(cfg) || !email || !token) throw new Error('Jira needs tickets.jira.base_url plus the email and token env vars');
  const res = await fetch(`${baseUrl(cfg)}${path}`, {
    headers: { Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}` },
  });
  if (!res.ok) throw new Error(`Jira API error ${res.status}: ${await res.text()}`);
  return res.json();
}

// Jira stores rich text as a tree (Atlassian Document Format): keep the text, one line per block.
function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n\n' : '');
  return ['paragraph', 'heading', 'listItem', 'codeBlock'].includes(node.type) ? `${inner}\n` : inner;
}
