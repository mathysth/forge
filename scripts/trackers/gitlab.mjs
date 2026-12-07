// GitLab, through the glab CLI (authenticated with `glab auth login`). The project comes from the
// issue URL, else tickets.gitlab.repo, else the repository glab runs in.
import { issueNumber, sh, slugBranch } from './common.mjs';

export function fetchTicket(ref, cfg, cwd) {
  const iid = issueNumber(ref);
  const project = projectFromUrl(ref) || cfg.gitlab?.repo || '';
  const api = project ? `projects/${encodeURIComponent(project)}` : 'projects/:id';
  const issue = JSON.parse(sh('glab', ['api', `${api}/issues/${iid}`], cwd));
  const notes = JSON.parse(sh('glab', ['api', `${api}/issues/${iid}/notes?sort=asc&per_page=100`], cwd));
  let links = [];
  try {
    links = JSON.parse(sh('glab', ['api', `${api}/issues/${iid}/links`], cwd));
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

export function listTickets(opts, cfg, cwd) {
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
