// GitHub, through the gh CLI (authenticated with `gh auth login`) or, with "via": "api", its REST API
// with a token (env var tickets.github.token_env, GITHUB_TOKEN by default). The repository comes from
// the issue URL, else tickets.github.repo, else (CLI only) the repository gh runs in.
import { getJson, issueNumber, sh } from './common.mjs';

const API = 'https://api.github.com';

function api(path, cfg) {
  const tokenEnv = cfg.github?.token_env || 'GITHUB_TOKEN';
  return getJson(`${API}/${path}`, { Authorization: `Bearer ${process.env[tokenEnv] || ''}`, Accept: 'application/vnd.github+json' }, tokenEnv);
}

function repoOf(ref, cfg) {
  const repo = String(ref).match(/github\.com\/([^/]+\/[^/]+)\//)?.[1] || cfg.github?.repo;
  if (!repo) throw new Error('set tickets.github.repo (owner/name) or give the issue URL: the API cannot guess the repository');
  return repo;
}

async function fetchWithApi(ref, cfg) {
  const repo = repoOf(ref, cfg);
  const n = issueNumber(ref);
  const issue = await api(`repos/${repo}/issues/${n}`, cfg);
  const comments = await api(`repos/${repo}/issues/${n}/comments?per_page=100`, cfg);
  return {
    source: 'github',
    id: String(issue.number),
    url: issue.html_url,
    title: issue.title,
    body: issue.body || '',
    state: issue.state,
    labels: (issue.labels || []).map((l) => l.name),
    assignees: (issue.assignees || []).map((a) => a.login),
    milestone: issue.milestone?.title || null,
    comments: comments.filter((c) => c.user?.type !== 'Bot').map((c) => ({ author: c.user?.login, created_at: c.created_at, body: c.body })),
    links: [],
  };
}

export async function fetchTicket(ref, cfg, cwd) {
  if (cfg.github?.via === 'api') return fetchWithApi(ref, cfg);
  const args = ['issue', 'view', issueNumber(ref), '--json', 'number,title,body,state,labels,assignees,milestone,comments,url'];
  const repo = String(ref).match(/github\.com\/([^/]+\/[^/]+)\//)?.[1] || cfg.github?.repo;
  if (repo) args.push('-R', repo);
  const issue = JSON.parse(sh('gh', args, cwd));
  return {
    source: 'github',
    id: String(issue.number),
    url: issue.url,
    title: issue.title,
    body: issue.body || '',
    state: issue.state,
    labels: (issue.labels || []).map((l) => l.name),
    assignees: (issue.assignees || []).map((a) => a.login),
    milestone: issue.milestone?.title || null,
    comments: (issue.comments || []).map((c) => ({ author: c.author?.login, created_at: c.createdAt, body: c.body })),
    links: [],
  };
}

export async function listTickets(opts, cfg, cwd) {
  if (cfg.github?.via === 'api') {
    const query = new URLSearchParams({ state: 'open', per_page: '100' });
    if (opts.label) query.set('labels', opts.label);
    if (opts.assignee) query.set('assignee', opts.assignee);
    const issues = (await api(`repos/${repoOf('', cfg)}/issues?${query}`, cfg)).filter((i) => !i.pull_request);
    return issues.filter((i) => !opts.milestone || i.milestone?.title === opts.milestone).map((i) => ({
      id: String(i.number), title: i.title, state: i.state, url: i.html_url,
      labels: i.labels.map((l) => l.name), assignees: i.assignees.map((a) => a.login), milestone: i.milestone?.title || null,
    }));
  }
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
