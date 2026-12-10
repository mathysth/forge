import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeBin, makeProject, pathWith, runScript, writeFile } from '../helpers.mjs';
import { issueKey, issueNumber, slugBranch } from '../../plugin/scripts/trackers/common.mjs';
import * as github from '../../plugin/scripts/trackers/github.mjs';
import * as gitlab from '../../plugin/scripts/trackers/gitlab.mjs';
import * as jira from '../../plugin/scripts/trackers/jira.mjs';
import * as linear from '../../plugin/scripts/trackers/linear.mjs';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-trackers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setEnv(t, vars) {
  const before = {};
  for (const [key, value] of Object.entries(vars)) {
    before[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

// routes: [[regex on the URL, JSON body, status = 200]]. Unmatched URLs answer 404.
function stubFetch(t, routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const route = routes.find(([re]) => re.test(String(url)));
    if (!route) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(route[1]), { status: route[2] || 200 });
  };
  t.after(() => { globalThis.fetch = original; });
  return calls;
}

const heredoc = (value) => `cat <<'EOF'\n${JSON.stringify(value)}\nEOF\n`;

const GITLAB_ISSUE = {
  iid: 12, web_url: 'https://gitlab.com/group/project/-/issues/12', title: 'Corriger l\'écran de connexion', description: 'The login fails.',
  state: 'opened', labels: ['bug', 'front'], assignees: [{ username: 'alice' }], milestone: { title: 'Sprint 4' }, confidential: false,
};
const GITLAB_NOTES = [
  { system: false, author: { username: 'bob' }, created_at: '2026-01-01T10:00:00Z', body: 'First' },
  { system: true, author: { username: 'bob' }, created_at: '2026-01-01T11:00:00Z', body: 'added ~bug label' },
  { system: false, author: { username: 'carol' }, created_at: '2026-01-02T10:00:00Z', body: 'Second' },
];
const GITLAB_LINKS = [{ iid: 7, title: 'Parent', web_url: 'https://gitlab.com/group/project/-/issues/7', link_type: 'relates_to', project_id: 3 }];

function fakeGlab(t, { issue = GITLAB_ISSUE, notes = GITLAB_NOTES, links = GITLAB_LINKS, list = [] } = {}) {
  const log = join(scratch(t), 'glab.log');
  const bin = fakeBin(t, {
    glab: `echo "$@" >> '${log}'
case "$*" in
  "issue list"*) ${heredoc(list)} ;;
  *"/notes"*) ${heredoc(notes)} ;;
  *"/links") ${links ? heredoc(links) : 'echo "404 Not Found" >&2; exit 1'} ;;
  *) ${heredoc(issue)} ;;
esac`,
  });
  return { bin, calls: () => readFileSync(log, 'utf8').trim().split('\n') };
}

function fakeGh(t, { issue, list = [] }) {
  const log = join(scratch(t), 'gh.log');
  const bin = fakeBin(t, {
    gh: `echo "$@" >> '${log}'
case "$*" in
  "issue list"*) ${heredoc(list)} ;;
  *) ${heredoc(issue)} ;;
esac`,
  });
  return { bin, calls: () => readFileSync(log, 'utf8').trim().split('\n') };
}

test('common: issueNumber reads numbers, #numbers and issue, work item and pull URLs', () => {
  assert.equal(issueNumber('12'), '12');
  assert.equal(issueNumber('#12'), '12');
  assert.equal(issueNumber(12), '12');
  assert.equal(issueNumber('https://gitlab.com/g/p/-/issues/34'), '34');
  assert.equal(issueNumber('https://gitlab.com/g/p/-/work_items/35#note_1'), '35');
  assert.equal(issueNumber('https://github.com/o/r/pull/36'), '36');
  assert.throws(() => issueNumber('ABC-12'), /cannot read an issue number/);
});

test('common: issueKey reads ABC-123 alone or inside a URL', () => {
  assert.equal(issueKey('ABC-12'), 'ABC-12');
  assert.equal(issueKey('https://linear.app/acme/issue/ENG-42/some-title'), 'ENG-42');
  assert.equal(issueKey('https://acme.atlassian.net/browse/PROJ-7'), 'PROJ-7');
  assert.equal(issueKey('12'), undefined);
});

test('common: slugBranch is ascii kebab-case, at most 100 characters, without trailing dash', () => {
  assert.equal(slugBranch('12', 'Corriger l\'écran de connexion !'), '12-corriger-l-ecran-de-connexion');
  assert.equal(slugBranch('3', ''), '3');
  const long = slugBranch('9', 'word '.repeat(40));
  assert.ok(long.length <= 100);
  assert.ok(!long.endsWith('-'));
});

test('ticket fetch (gitlab cli): normalized ticket without system notes, with links and branch', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'gitlab' } } });
  const glab = fakeGlab(t);
  const res = runScript('ticket.mjs', ['fetch', '12'], { cwd: dir, env: { PATH: pathWith(glab.bin) } });
  assert.equal(res.code, 0, res.stderr);
  const { fetched_at, ...ticket } = res.json;
  assert.ok(!Number.isNaN(Date.parse(fetched_at)));
  assert.deepEqual(ticket, {
    source: 'gitlab',
    id: '12',
    url: 'https://gitlab.com/group/project/-/issues/12',
    title: 'Corriger l\'écran de connexion',
    body: 'The login fails.',
    state: 'opened',
    labels: ['bug', 'front'],
    assignees: ['alice'],
    milestone: 'Sprint 4',
    branch: '12-corriger-l-ecran-de-connexion',
    comments: [
      { author: 'bob', created_at: '2026-01-01T10:00:00Z', body: 'First' },
      { author: 'carol', created_at: '2026-01-02T10:00:00Z', body: 'Second' },
    ],
    links: [{ id: '7', title: 'Parent', url: 'https://gitlab.com/group/project/-/issues/7', relation: 'relates_to', project_id: 3 }],
    ref: '12',
  });
  const calls = glab.calls();
  assert.ok(calls.includes('api projects/:id/issues/12'), calls.join('\n'));
  assert.ok(calls.includes('api projects/:id/issues/12/notes?sort=asc&per_page=100'), calls.join('\n'));
});

test('ticket fetch (gitlab cli): the project comes from the issue URL, links may be unavailable, confidential titles stay hidden', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'gitlab' } } });
  const glab = fakeGlab(t, { issue: { ...GITLAB_ISSUE, confidential: true }, links: null });
  const res = runScript('ticket.mjs', ['fetch', 'https://gitlab.example.com/group/sub/project/-/issues/12'], { cwd: dir, env: { PATH: pathWith(glab.bin) } });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.links, []);
  assert.equal(res.json.branch, '12-confidential-issue');
  assert.ok(glab.calls().includes('api projects/group%2Fsub%2Fproject/issues/12'), glab.calls().join('\n'));
});

test('ticket list (gitlab cli): passes the filters to glab and normalizes the issues', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'gitlab', gitlab: { repo: 'group/project' } } } });
  const glab = fakeGlab(t, { list: [{ iid: 4, title: 'A', state: 'opened', labels: ['x'], web_url: 'u4', assignees: [{ username: 'al' }], milestone: null }] });
  const res = runScript('ticket.mjs', ['list', '--milestone', 'Sprint 4', '--label', 'bug', '--assignee', 'al'], { cwd: dir, env: { PATH: pathWith(glab.bin) } });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json, [{ id: '4', title: 'A', state: 'opened', labels: ['x'], url: 'u4', assignees: ['al'], milestone: null }]);
  assert.deepEqual(glab.calls(), ['issue list -O json --per-page 100 -R group/project --milestone Sprint 4 --label bug --assignee al']);
});

test('ticket fetch (github cli): normalized ticket, repository taken from the URL', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'github' } } });
  const gh = fakeGh(t, {
    issue: {
      number: 3, title: 'Add dark mode', body: null, state: 'OPEN', url: 'https://github.com/o/r/issues/3',
      labels: [{ name: 'feature' }], assignees: [{ login: 'dan' }], milestone: null,
      comments: [{ author: { login: 'eve' }, createdAt: '2026-02-01T00:00:00Z', body: 'please' }],
    },
  });
  const res = runScript('ticket.mjs', ['fetch', 'https://github.com/o/r/issues/3'], { cwd: dir, env: { PATH: pathWith(gh.bin) } });
  assert.equal(res.code, 0, res.stderr);
  const { fetched_at, ...ticket } = res.json;
  assert.deepEqual(ticket, {
    source: 'github', id: '3', url: 'https://github.com/o/r/issues/3', title: 'Add dark mode', body: '', state: 'OPEN',
    labels: ['feature'], assignees: ['dan'], milestone: null,
    comments: [{ author: 'eve', created_at: '2026-02-01T00:00:00Z', body: 'please' }],
    links: [], branch: '3-add-dark-mode', ref: 'https://github.com/o/r/issues/3',
  });
  assert.deepEqual(gh.calls(), ['issue view 3 --json number,title,body,state,labels,assignees,milestone,comments,url -R o/r']);
});

test('ticket list (github cli): passes the filters to gh', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'github', github: { repo: 'o/r' } } } });
  const gh = fakeGh(t, { issue: {}, list: [{ number: 5, title: 'B', state: 'OPEN', url: 'u5', labels: [{ name: 'bug' }], assignees: [], milestone: { title: 'v1' } }] });
  const res = runScript('ticket.mjs', ['list', '--label', 'bug', '--milestone', 'v1'], { cwd: dir, env: { PATH: pathWith(gh.bin) } });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json, [{ id: '5', title: 'B', state: 'OPEN', url: 'u5', labels: ['bug'], assignees: [], milestone: 'v1' }]);
  assert.deepEqual(gh.calls(), ['issue list --limit 100 --json number,title,state,labels,assignees,milestone,url -R o/r --milestone v1 --label bug']);
});

test('ticket fetch: a missing tracker CLI is a readable error', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'gitlab' } } });
  const emptyBin = fakeBin(t, {});
  const res = runScript('ticket.mjs', ['fetch', '12'], { cwd: dir, env: { PATH: emptyBin } });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /glab is not installed or not on PATH/);
});

test('ticket fetch: a failing tracker CLI reports its command', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'github' } } });
  const bin = fakeBin(t, { gh: 'echo "HTTP 401: Bad credentials" >&2; exit 1' });
  const res = runScript('ticket.mjs', ['fetch', '3'], { cwd: dir, env: { PATH: pathWith(bin) } });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /gh issue view 3 .* failed: HTTP 401: Bad credentials/);
});

test('ticket fetch: api mode without its token env var says which variable to set', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'github', github: { via: 'api', repo: 'o/r', token_env: 'FORGE_TEST_UNSET_TOKEN' } } } });
  const res = runScript('ticket.mjs', ['fetch', '3'], { cwd: dir, env: { FORGE_TEST_UNSET_TOKEN: '' } });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /FORGE_TEST_UNSET_TOKEN is not set/);
});

test('ticket fetch: an unknown source is refused', (t) => {
  const dir = makeProject(t);
  const res = runScript('ticket.mjs', ['fetch', '1', '--source', 'trello'], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /unknown ticket source "trello"/);
});

test('ticket: no command prints the usage', (t) => {
  const dir = makeProject(t);
  const res = runScript('ticket.mjs', [], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /usage: ticket\.mjs fetch/);
});

test('ticket fetch (file): reads <id>.md from the tickets folder, title from its first heading', (t) => {
  const dir = makeProject(t, { files: { '.forge/tickets/3.md': 'Intro\n\n# Export as CSV\n\nDetails\n', 'README.md': 'x\n' } });
  const res = runScript('ticket.mjs', ['fetch', '#3'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.json.source, 'file');
  assert.equal(res.json.id, '3');
  assert.equal(res.json.title, 'Export as CSV');
  assert.equal(res.json.body, 'Intro\n\n# Export as CSV\n\nDetails\n');
  assert.equal(res.json.branch, '3-export-as-csv');
  assert.deepEqual([res.json.labels, res.json.comments, res.json.links], [[], [], []]);
});

test('ticket fetch (file): a missing ticket file is an error', (t) => {
  const dir = makeProject(t);
  const res = runScript('ticket.mjs', ['fetch', '99'], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /ticket file not found: .*99\.md/);
});

test('ticket list (file): every Markdown ticket in tickets.file.dir', (t) => {
  const dir = makeProject(t, {
    config: { tickets: { source: 'file', file: { dir: 'docs/tickets' } } },
    files: { 'docs/tickets/1.md': '# One\n', 'docs/tickets/2.md': 'no heading\n', 'docs/tickets/notes.txt': 'skip\n' },
  });
  const res = runScript('ticket.mjs', ['list'], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(res.json.map(({ id, title }) => ({ id, title })).sort((a, b) => a.id.localeCompare(b.id)), [{ id: '1', title: 'One' }, { id: '2', title: '2' }]);
});

const MCP_TRACKERS = { gitlab: { via: 'mcp' }, github: { via: 'mcp' }, linear: { via: 'mcp' }, jira: { via: 'mcp', mcp_server: 'atlassian' } };

test('ticket fetch with via mcp: exit 3 with the source the ref picks and the normalized fields', async (t) => {
  const cases = [
    ['12', 'gitlab', 'gitlab'],
    ['https://gitlab.example.com/g/p/-/issues/4', 'gitlab', 'gitlab'],
    ['https://github.com/o/r/issues/3', 'gitlab', 'github'],
    ['https://linear.app/acme/issue/ENG-1/title', 'gitlab', 'linear'],
    ['https://acme.atlassian.net/browse/PROJ-7', 'gitlab', 'jira'],
    ['ABC-12', 'gitlab', 'linear'],
    ['ABC-12', 'jira', 'jira'],
    ['ABC-12', 'linear', 'linear'],
  ];
  for (const [ref, configured, expected] of cases) {
    await t.test(`${ref} in a ${configured} project → ${expected}`, (t) => {
      const dir = makeProject(t, { config: { tickets: { source: configured, ...MCP_TRACKERS } } });
      const res = runScript('ticket.mjs', ['fetch', ref], { cwd: dir });
      assert.equal(res.code, 3, res.stderr);
      assert.equal(res.json.via, 'mcp');
      assert.equal(res.json.action, 'fetch');
      assert.equal(res.json.source, expected);
      assert.equal(res.json.ref, ref);
      assert.equal(res.json.mcp_server, expected === 'jira' ? 'atlassian' : expected);
      for (const field of ['source', 'id', 'title', 'body', 'labels[]', 'assignees[]', 'comments[{author,created_at,body}]', 'links[{id,title,url,relation}]']) {
        assert.ok(res.json.normalized_fields.includes(field), field);
      }
      assert.match(res.json.instructions, /validate/);
    });
  }
});

test('ticket fetch with via mcp: --source overrides what the ref suggests', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'gitlab', ...MCP_TRACKERS } } });
  const res = runScript('ticket.mjs', ['fetch', '12', '--source', 'github'], { cwd: dir });
  assert.equal(res.code, 3);
  assert.equal(res.json.source, 'github');
});

test('ticket list with via mcp: exit 3 with the filters', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'linear', ...MCP_TRACKERS } } });
  const res = runScript('ticket.mjs', ['list', '--cycle', 'current', '--label', 'bug'], { cwd: dir });
  assert.equal(res.code, 3);
  assert.equal(res.json.action, 'list');
  assert.equal(res.json.source, 'linear');
  assert.deepEqual(res.json.filters, { cycle: 'current', label: 'bug' });
});

const GOOD_TICKET = {
  source: 'gitlab', id: '12', url: 'u', title: 'T', body: 'B', state: 'opened', labels: [], assignees: [], milestone: null,
  comments: [{ author: 'a', created_at: '2026-01-01T00:00:00Z', body: 'one' }, { author: 'b', created_at: '2026-01-02T00:00:00Z', body: 'two' }],
  links: [],
};

test('ticket validate accepts a normalized ticket', (t) => {
  const dir = makeProject(t);
  writeFile(dir, 'ticket.json', JSON.stringify(GOOD_TICKET));
  const res = runScript('ticket.mjs', ['validate', join(dir, 'ticket.json')], { cwd: dir });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout, 'ticket ok: gitlab 12, 2 comments, 0 links\n');
});

test('ticket validate rejects missing fields, an unknown source, bad comments and newest-first order', (t) => {
  const dir = makeProject(t);
  const bad = { ...GOOD_TICKET, source: 'trello', title: 3, labels: 'bug', comments: [...GOOD_TICKET.comments].reverse().concat({ created_at: '2026-01-03T00:00:00Z' }) };
  delete bad.links;
  writeFile(dir, 'ticket.json', JSON.stringify(bad));
  const res = runScript('ticket.mjs', ['validate', join(dir, 'ticket.json')], { cwd: dir });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /ticket not normalized/);
  for (const message of ['title must be a string', 'labels must be an array', 'links must be an array', 'source must be gitlab|github|linear|jira|file', 'comments[2].body must be a string', 'comments must be oldest first (comments[1])']) {
    assert.ok(res.stderr.includes(message), `${message}\n${res.stderr}`);
  }
});

test('ticket validate rejects invalid JSON and a missing file', (t) => {
  const dir = makeProject(t);
  writeFile(dir, 'ticket.json', '{ nope');
  const invalid = runScript('ticket.mjs', ['validate', join(dir, 'ticket.json')], { cwd: dir });
  assert.equal(invalid.code, 1);
  assert.match(invalid.stderr, /is not valid JSON/);
  const missing = runScript('ticket.mjs', ['validate', join(dir, 'nope.json')], { cwd: dir });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /usage: ticket\.mjs validate/);
});

test('gitlab api: token header, project from config, links endpoint failure tolerated', async (t) => {
  setEnv(t, { FORGE_TEST_GITLAB: 'secret' });
  const calls = stubFetch(t, [[/\/notes\?/, GITLAB_NOTES], [/\/links$/, { message: 'nope' }, 404], [/\/issues\/12$/, GITLAB_ISSUE]]);
  const ticket = await gitlab.fetchTicket('12', { gitlab: { via: 'api', repo: 'group/project', token_env: 'FORGE_TEST_GITLAB' } });
  assert.equal(calls[0].url, 'https://gitlab.com/api/v4/projects/group%2Fproject/issues/12');
  assert.equal(calls[1].url, 'https://gitlab.com/api/v4/projects/group%2Fproject/issues/12/notes?sort=asc&per_page=100');
  assert.equal(calls[0].init.headers['PRIVATE-TOKEN'], 'secret');
  assert.deepEqual(ticket.comments.map((c) => c.body), ['First', 'Second']);
  assert.deepEqual(ticket.links, []);
  assert.equal(ticket.branch, '12-corriger-l-ecran-de-connexion');
});

test('gitlab api: base URL and project come from the issue URL', async (t) => {
  setEnv(t, { GITLAB_TOKEN: 'secret' });
  const calls = stubFetch(t, [[/\/notes\?/, []], [/\/links$/, []], [/\/issues\/5$/, { ...GITLAB_ISSUE, iid: 5 }]]);
  await gitlab.fetchTicket('https://git.acme.io/team/app/-/issues/5', { gitlab: { via: 'api' } });
  assert.equal(calls[0].url, 'https://git.acme.io/api/v4/projects/team%2Fapp/issues/5');
});

test('gitlab api: without a project or without a token it fails before any request', async (t) => {
  setEnv(t, { FORGE_TEST_GITLAB_UNSET: undefined });
  const calls = stubFetch(t, []);
  await assert.rejects(gitlab.fetchTicket('12', { gitlab: { via: 'api', token_env: 'FORGE_TEST_GITLAB_UNSET' } }), /set tickets\.gitlab\.repo/);
  await assert.rejects(gitlab.fetchTicket('12', { gitlab: { via: 'api', repo: 'g/p', token_env: 'FORGE_TEST_GITLAB_UNSET' } }), /FORGE_TEST_GITLAB_UNSET is not set/);
  assert.equal(calls.length, 0);
});

test('gitlab api: an HTTP error on the issue is reported with its status', async (t) => {
  setEnv(t, { FORGE_TEST_GITLAB: 'secret' });
  stubFetch(t, [[/\/issues\/12$/, { message: '401 Unauthorized' }, 401]]);
  await assert.rejects(gitlab.fetchTicket('12', { gitlab: { via: 'api', repo: 'g/p', token_env: 'FORGE_TEST_GITLAB' } }), /GET .*issues\/12 failed: 401/);
});

test('gitlab api list: filters go in the query string', async (t) => {
  setEnv(t, { FORGE_TEST_GITLAB: 'secret' });
  const calls = stubFetch(t, [[/\/issues\?/, [{ iid: 1, title: 'A', state: 'opened', labels: [], web_url: 'u1', assignees: [], milestone: { title: 'S1' } }]]]);
  const list = await gitlab.listTickets({ milestone: 'S1', label: 'bug', assignee: 'al' }, { gitlab: { via: 'api', repo: 'g/p', token_env: 'FORGE_TEST_GITLAB' } });
  const query = new URL(calls[0].url).searchParams;
  assert.equal(query.get('state'), 'opened');
  assert.equal(query.get('milestone'), 'S1');
  assert.equal(query.get('labels'), 'bug');
  assert.equal(query.get('assignee_username'), 'al');
  assert.deepEqual(list, [{ id: '1', title: 'A', state: 'opened', labels: [], url: 'u1', assignees: [], milestone: 'S1' }]);
});

test('github api: bearer token, repository from the URL, bot comments dropped', async (t) => {
  setEnv(t, { FORGE_TEST_GITHUB: 'ghs' });
  const calls = stubFetch(t, [
    [/\/comments\?/, [
      { user: { login: 'eve', type: 'User' }, created_at: '2026-01-01T00:00:00Z', body: 'human' },
      { user: { login: 'ci[bot]', type: 'Bot' }, created_at: '2026-01-02T00:00:00Z', body: 'coverage 80%' },
    ]],
    [/\/issues\/3$/, { number: 3, html_url: 'https://github.com/o/r/issues/3', title: 'T', body: 'B', state: 'open', labels: [{ name: 'bug' }], assignees: [{ login: 'dan' }], milestone: { title: 'v1' } }],
  ]);
  const ticket = await github.fetchTicket('https://github.com/o/r/issues/3', { github: { via: 'api', token_env: 'FORGE_TEST_GITHUB' } });
  assert.equal(calls[0].url, 'https://api.github.com/repos/o/r/issues/3');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer ghs');
  assert.deepEqual(ticket, {
    source: 'github', id: '3', url: 'https://github.com/o/r/issues/3', title: 'T', body: 'B', state: 'open',
    labels: ['bug'], assignees: ['dan'], milestone: 'v1',
    comments: [{ author: 'eve', created_at: '2026-01-01T00:00:00Z', body: 'human' }], links: [],
  });
});

test('github api: without a repository it asks for tickets.github.repo', async (t) => {
  setEnv(t, { FORGE_TEST_GITHUB: 'ghs' });
  stubFetch(t, []);
  await assert.rejects(github.fetchTicket('3', { github: { via: 'api', token_env: 'FORGE_TEST_GITHUB' } }), /set tickets\.github\.repo/);
});

test('github api list: pull requests skipped, milestone filtered, label and assignee in the query', async (t) => {
  setEnv(t, { FORGE_TEST_GITHUB: 'ghs' });
  const issue = (number, milestone, extra = {}) => ({ number, title: `#${number}`, state: 'open', html_url: `u${number}`, labels: [], assignees: [], milestone: milestone && { title: milestone }, ...extra });
  const calls = stubFetch(t, [[/\/issues\?/, [issue(1, 'v1'), issue(2, 'v2'), issue(3, 'v1', { pull_request: {} })]]]);
  const list = await github.listTickets({ milestone: 'v1', label: 'bug', assignee: 'dan' }, { github: { via: 'api', repo: 'o/r', token_env: 'FORGE_TEST_GITHUB' } });
  const query = new URL(calls[0].url).searchParams;
  assert.equal(query.get('labels'), 'bug');
  assert.equal(query.get('assignee'), 'dan');
  assert.deepEqual(list.map((i) => i.id), ['1']);
});

const LINEAR_ISSUE = {
  identifier: 'ENG-42', title: 'Faster search', description: null, url: 'https://linear.app/acme/issue/ENG-42', branchName: '',
  state: { name: 'Todo' }, assignee: { name: 'Ann' }, cycle: { number: 3, name: null },
  labels: { nodes: [{ name: 'perf' }] },
  comments: { nodes: [
    { body: 'second', createdAt: '2026-01-02T00:00:00Z', user: { name: 'Bo' } },
    { body: 'first', createdAt: '2026-01-01T00:00:00Z', user: { name: 'Al' } },
  ] },
  relations: { nodes: [{ type: 'blocks', relatedIssue: { identifier: 'ENG-1', title: 'Index', url: 'https://linear.app/acme/issue/ENG-1' } }] },
};

test('linear: normalized ticket, comments oldest first, cycle as milestone, branch fallback', async (t) => {
  setEnv(t, { FORGE_TEST_LINEAR: 'lin_key' });
  const calls = stubFetch(t, [[/linear\.app\/graphql/, { data: { issue: LINEAR_ISSUE } }]]);
  const ticket = await linear.fetchTicket('https://linear.app/acme/issue/ENG-42/faster-search', { linear: { api_key_env: 'FORGE_TEST_LINEAR' } });
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'lin_key');
  assert.deepEqual(JSON.parse(calls[0].init.body).variables, { id: 'ENG-42' });
  assert.deepEqual(ticket, {
    source: 'linear', id: 'ENG-42', url: 'https://linear.app/acme/issue/ENG-42', title: 'Faster search', body: '', state: 'Todo',
    labels: ['perf'], assignees: ['Ann'], milestone: 'Cycle 3', branch: 'eng-42-faster-search',
    comments: [
      { author: 'Al', created_at: '2026-01-01T00:00:00Z', body: 'first' },
      { author: 'Bo', created_at: '2026-01-02T00:00:00Z', body: 'second' },
    ],
    links: [{ id: 'ENG-1', title: 'Index', url: 'https://linear.app/acme/issue/ENG-1', relation: 'blocks' }],
  });
});

test('linear: the branch Linear suggests wins', async (t) => {
  setEnv(t, { FORGE_TEST_LINEAR: 'lin_key' });
  stubFetch(t, [[/graphql/, { data: { issue: { ...LINEAR_ISSUE, branchName: 'ann/eng-42-faster-search', cycle: { number: 3, name: 'Q1 sprint' } } } }]]);
  const ticket = await linear.fetchTicket('ENG-42', { linear: { api_key_env: 'FORGE_TEST_LINEAR' } });
  assert.equal(ticket.branch, 'ann/eng-42-faster-search');
  assert.equal(ticket.milestone, 'Q1 sprint');
});

test('linear: missing key, bad ref and GraphQL errors are readable', async (t) => {
  setEnv(t, { FORGE_TEST_LINEAR_UNSET: undefined, FORGE_TEST_LINEAR: 'lin_key' });
  stubFetch(t, [[/graphql/, { errors: [{ message: 'Entity not found' }] }]]);
  await assert.rejects(linear.fetchTicket('ENG-1', { linear: { api_key_env: 'FORGE_TEST_LINEAR_UNSET' } }), /Linear API key missing: set FORGE_TEST_LINEAR_UNSET/);
  await assert.rejects(linear.fetchTicket('12', { linear: {} }), /cannot read a Linear identifier/);
  await assert.rejects(linear.fetchTicket('ENG-1', { linear: { api_key_env: 'FORGE_TEST_LINEAR' } }), /Linear API error: .*Entity not found/);
});

test('linear list: team, current cycle, label and "me" become the issue filter', async (t) => {
  setEnv(t, { FORGE_TEST_LINEAR: 'lin_key' });
  const calls = stubFetch(t, [[/graphql/, { data: { issues: { nodes: [{ identifier: 'ENG-1', title: 'A', url: 'u', state: { name: 'Todo' }, labels: { nodes: [] }, assignee: null, cycle: null }] } } }]]);
  const list = await linear.listTickets({ cycle: 'current', label: 'bug', assignee: 'me' }, { linear: { team: 'ENG', api_key_env: 'FORGE_TEST_LINEAR' } });
  assert.deepEqual(JSON.parse(calls[0].init.body).variables.filter, {
    state: { type: { nin: ['completed', 'canceled'] } },
    team: { key: { eq: 'ENG' } },
    cycle: { isActive: { eq: true } },
    labels: { name: { eq: 'bug' } },
    assignee: { isMe: { eq: true } },
  });
  assert.deepEqual(list, [{ id: 'ENG-1', title: 'A', state: 'Todo', url: 'u', labels: [], assignees: [], milestone: null }]);
});

const JIRA_CFG = { jira: { base_url: 'https://acme.atlassian.net/', email_env: 'FORGE_TEST_JIRA_EMAIL', token_env: 'FORGE_TEST_JIRA_TOKEN' } };
const adf = (...paragraphs) => ({ type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });

test('jira: basic auth, rich text flattened, links and browse URL', async (t) => {
  setEnv(t, { FORGE_TEST_JIRA_EMAIL: 'me@acme.io', FORGE_TEST_JIRA_TOKEN: 'tok' });
  const calls = stubFetch(t, [[/\/rest\/api\/3\/issue\/PROJ-7/, {
    key: 'PROJ-7',
    fields: {
      summary: 'Export', description: adf('Line one', 'Line two'), status: { name: 'In Progress' }, labels: ['csv'], assignee: { displayName: 'Ann' },
      comment: { comments: [{ author: { displayName: 'Bo' }, created: '2026-01-01T00:00:00.000+0000', body: adf('Looks good') }] },
      issuelinks: [{ type: { name: 'Blocks' }, outwardIssue: { key: 'PROJ-8', fields: { summary: 'Import' } } }],
    },
  }]]);
  const ticket = await jira.fetchTicket('https://acme.atlassian.net/browse/PROJ-7', JIRA_CFG);
  assert.match(calls[0].url, /^https:\/\/acme\.atlassian\.net\/rest\/api\/3\/issue\/PROJ-7\?/);
  assert.equal(calls[0].init.headers.Authorization, `Basic ${Buffer.from('me@acme.io:tok').toString('base64')}`);
  assert.match(ticket.body, /^Line one\n+Line two$/);
  assert.deepEqual({ ...ticket, body: undefined }, {
    source: 'jira', id: 'PROJ-7', url: 'https://acme.atlassian.net/browse/PROJ-7', title: 'Export', body: undefined,
    state: 'In Progress', labels: ['csv'], assignees: ['Ann'], milestone: null,
    comments: [{ author: 'Bo', created_at: '2026-01-01T00:00:00.000+0000', body: 'Looks good' }],
    links: [{ id: 'PROJ-8', title: 'Import', url: null, relation: 'Blocks' }],
  });
});

test('jira: missing credentials or a bad key fail before any request', async (t) => {
  setEnv(t, { FORGE_TEST_JIRA_EMAIL: 'me@acme.io', FORGE_TEST_JIRA_TOKEN: undefined });
  const calls = stubFetch(t, []);
  await assert.rejects(jira.fetchTicket('PROJ-7', JIRA_CFG), /Jira needs tickets\.jira\.base_url plus the email and token env vars/);
  await assert.rejects(jira.fetchTicket('12', JIRA_CFG), /cannot read a Jira key/);
  assert.equal(calls.length, 0);
});

test('jira list: my open issues by default, --jql when given', async (t) => {
  setEnv(t, { FORGE_TEST_JIRA_EMAIL: 'me@acme.io', FORGE_TEST_JIRA_TOKEN: 'tok' });
  const calls = stubFetch(t, [[/search\/jql/, { issues: [{ key: 'PROJ-1', fields: { summary: 'A', status: { name: 'To Do' }, labels: [], assignee: null } }] }]]);
  const list = await jira.listTickets({}, JIRA_CFG);
  await jira.listTickets({ jql: 'project = PROJ' }, JIRA_CFG);
  assert.equal(new URL(calls[0].url).searchParams.get('jql'), 'assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC');
  assert.equal(new URL(calls[1].url).searchParams.get('jql'), 'project = PROJ');
  assert.deepEqual(list, [{ id: 'PROJ-1', title: 'A', state: 'To Do', labels: [], assignees: [], url: null, milestone: null }]);
});
