// Linear, through its GraphQL API with a personal API key (env var tickets.linear.api_key_env,
// LINEAR_API_KEY by default). A cycle plays the part of a milestone.
import { issueKey, slugBranch } from './common.mjs';

export async function fetchTicket(ref, cfg) {
  const id = issueKey(ref);
  if (!id) throw new Error(`cannot read a Linear identifier (ABC-123) from "${ref}"`);
  const { issue } = await query(cfg, `query($id: String!) { issue(id: $id) {
    identifier title description url branchName state { name } assignee { name } cycle { number name }
    labels { nodes { name } }
    comments(first: 100) { nodes { body createdAt user { name } } }
    relations { nodes { type relatedIssue { identifier title url } } }
  } }`, { id });
  return {
    source: 'linear',
    id: issue.identifier,
    url: issue.url,
    title: issue.title,
    body: issue.description || '',
    state: issue.state?.name,
    labels: issue.labels.nodes.map((l) => l.name),
    assignees: issue.assignee ? [issue.assignee.name] : [],
    milestone: cycleName(issue.cycle),
    branch: issue.branchName || slugBranch(issue.identifier.toLowerCase(), issue.title),
    comments: issue.comments.nodes
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => ({ author: c.user?.name, created_at: c.createdAt, body: c.body })),
    links: issue.relations.nodes.map((r) => ({ id: r.relatedIssue.identifier, title: r.relatedIssue.title, url: r.relatedIssue.url, relation: r.type })),
  };
}

// Open issues, filtered by team (config), current cycle, label, or assigned to me.
export async function listTickets(opts, cfg) {
  const filter = { state: { type: { nin: ['completed', 'canceled'] } } };
  if (cfg.linear?.team) filter.team = { key: { eq: cfg.linear.team } };
  if (opts.cycle === 'current') filter.cycle = { isActive: { eq: true } };
  if (opts.label) filter.labels = { name: { eq: opts.label } };
  if (opts.assignee === 'me') filter.assignee = { isMe: { eq: true } };
  const { issues } = await query(cfg, `query($filter: IssueFilter) { issues(first: 100, filter: $filter) { nodes {
    identifier title url state { name } labels { nodes { name } } assignee { name } cycle { number name }
  } } }`, { filter });
  return issues.nodes.map((i) => ({
    id: i.identifier, title: i.title, state: i.state?.name, url: i.url,
    labels: i.labels.nodes.map((l) => l.name), assignees: i.assignee ? [i.assignee.name] : [],
    milestone: cycleName(i.cycle),
  }));
}

const cycleName = (cycle) => (cycle ? cycle.name || `Cycle ${cycle.number}` : null);

async function query(cfg, graphql, variables) {
  const keyEnv = cfg.linear?.api_key_env || 'LINEAR_API_KEY';
  const key = process.env[keyEnv];
  if (!key) throw new Error(`Linear API key missing: set ${keyEnv}`);
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: key },
    body: JSON.stringify({ query: graphql, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`Linear API error: ${JSON.stringify(json.errors || res.status)}`);
  return json.data;
}
