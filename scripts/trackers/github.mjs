// GitHub, through the gh CLI (authenticated with `gh auth login`). The repository comes from the
// issue URL, else tickets.github.repo, else the repository gh runs in.
import { issueNumber, sh } from './common.mjs';

export function fetchTicket(ref, cfg, cwd) {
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

export function listTickets(opts, cfg, cwd) {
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
