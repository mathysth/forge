// GitLab, through the glab CLI (authenticated with `glab auth login`) or, with "via": "api", its REST
// API with a token (env var tickets.gitlab.token_env, GITLAB_TOKEN by default) on tickets.gitlab.base_url
// (default: the host of the issue URL, else https://gitlab.com). The project comes from the issue URL,
// else tickets.gitlab.repo, else (CLI only) the repository glab runs in.
import { getJson, issueNumber, sh, slugBranch } from './common.mjs';

// The same API paths through glab or plain HTTP.
function client(ref, cfg, cwd) {
  const gitlab = cfg.gitlab || {};
  if (gitlab.via !== 'api') return (path) => JSON.parse(sh('glab', ['api', path], cwd));
  const base = (gitlab.base_url || String(ref).match(/^https?:\/\/[^/]+/)?.[0] || 'https://gitlab.com').replace(/\/+$/, '');
  const tokenEnv = gitlab.token_env || 'GITLAB_TOKEN';
  return (path) => getJson(`${base}/api/v4/${path}`, { 'PRIVATE-TOKEN': process.env[tokenEnv] || '' }, tokenEnv);
}

function projectPath(ref, cfg) {
  const project = projectFromUrl(ref) || cfg.gitlab?.repo || '';
  if (!project && cfg.gitlab?.via === 'api') throw new Error('set tickets.gitlab.repo (group/project) or give the issue URL: the API cannot guess the project');
  return project ? `projects/${encodeURIComponent(project)}` : 'projects/:id';
}

export async function fetchTicket(ref, cfg, cwd) {
  const iid = issueNumber(ref);
  const get = client(ref, cfg, cwd);
  const api = projectPath(ref, cfg);
  const issue = await get(`${api}/issues/${iid}`);
  const notes = await get(`${api}/issues/${iid}/notes?sort=asc&per_page=100`);
  let links = [];
  try {
    links = await get(`${api}/issues/${iid}/links`);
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
    // GitLab's own suggestion for a confidential issue does not leak its title.
    branch: issue.confidential ? `${issue.iid}-confidential-issue` : slugBranch(issue.iid, issue.title),
    // System notes ("changed the description", "added label…") are not human comments.
    comments: notes.filter((n) => !n.system).map((n) => ({ author: n.author?.username, created_at: n.created_at, body: n.body })),
    links: links.map((l) => ({ id: String(l.iid), title: l.title, url: l.web_url, relation: l.link_type, project_id: l.project_id })),
  };
}

export async function listTickets(opts, cfg, cwd) {
  if (cfg.gitlab?.via === 'api') {
    const query = new URLSearchParams({ state: 'opened', per_page: '100' });
    if (opts.milestone) query.set('milestone', opts.milestone);
    if (opts.label) query.set('labels', opts.label);
    if (opts.assignee) query.set('assignee_username', opts.assignee);
    const issues = await client('', cfg, cwd)(`${projectPath('', cfg)}/issues?${query}`);
    return issues.map((i) => ({
      id: String(i.iid), title: i.title, state: i.state, labels: i.labels, url: i.web_url,
      assignees: (i.assignees || []).map((a) => a.username), milestone: i.milestone?.title || null,
    }));
  }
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

// https://gitlab.example.com/group/project/-/issues/12 → group/project
function projectFromUrl(ref) {
  return String(ref).match(/^https?:\/\/[^/]+\/(.+?)\/-\/(?:issues|work_items)\//)?.[1] || null;
}
