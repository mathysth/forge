import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeProject, writeFile } from '../helpers.mjs';
import { PLUGIN_ROOT, configErrors, defaultConfig, findProjectRoot, loadConfig, withoutDefaults } from '../../plugin/scripts/lib/config.mjs';
import { listAgents, listSkills } from '../../plugin/scripts/lib/skills.mjs';

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-config-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function withHome(t) {
  const home = tempDir(t);
  const before = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { process.env.HOME = before; });
  return home;
}

const skillFile = (name, description) => `---\nname: ${name}\ndescription: "${description}"\n---\n\nBody\n`;

test('findProjectRoot: the closest folder upwards with .forge/config.json', (t) => {
  const dir = makeProject(t);
  mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
  assert.equal(findProjectRoot(join(dir, 'src', 'deep')), dir);
  assert.equal(findProjectRoot(dir), dir);
});

test('findProjectRoot: null outside any forge project', (t) => {
  const dir = makeProject(t, { config: null });
  assert.equal(findProjectRoot(dir), null);
});

test('loadConfig: project keys over the defaults, objects merged key by key, lists replaced whole', (t) => {
  const dir = makeProject(t, { config: { tickets: { source: 'gitlab', gitlab: { repo: 'g/p' } }, git: { blocked: ['push'] }, branch: { base: 'develop' } } });
  const config = loadConfig(dir);
  const defaults = defaultConfig();
  assert.equal(config.tickets.source, 'gitlab');
  assert.equal(config.tickets.gitlab.repo, 'g/p');
  assert.equal(config.tickets.gitlab.via, 'cli');
  assert.equal(config.tickets.gitlab.token_env, 'GITLAB_TOKEN');
  assert.deepEqual(config.tickets.linear, defaults.tickets.linear);
  assert.deepEqual(config.git.blocked, ['push']);
  assert.equal(config.branch.base, 'develop');
  assert.equal(config.branch.pattern, defaults.branch.pattern);
  assert.equal(config.project.name, 'test');
  assert.deepEqual(config.paths, defaults.paths);
});

test('loadConfig: an unreadable config names the file', (t) => {
  const dir = makeProject(t, { config: null });
  writeFile(dir, '.forge/config.json', '{ "version": 1,');
  assert.throws(() => loadConfig(dir), /forge: cannot parse .*\.forge\/config\.json/);
});

test('configErrors: the shipped defaults are valid', () => {
  assert.deepEqual(configErrors(defaultConfig()), []);
});

test('configErrors: every invalid field is reported', () => {
  const config = {
    tickets: { source: 'trello', gitlab: { via: 'ftp' }, linear: { via: 'cli' } },
    branch: { base: '  ' },
    learn: { auto: 'yes' },
    worktree: { enabled: 1 },
    runtime: { kind: 'desktop' },
    checks: { on_edit: [{ run: '' }, { run: 'npx eslint {file}', match: '(' }], verify: [{ name: 'x' }] },
    git: { blocked: ['push', 3] },
  };
  assert.deepEqual(configErrors(config), [
    'tickets.source must be one of file, gitlab, github, linear, jira',
    'tickets.gitlab.via must be cli | api | mcp',
    'tickets.linear.via must be api | mcp',
    'branch.base must name a branch',
    'learn.auto must be true or false',
    'worktree.enabled must be true or false',
    'runtime.kind must be none | browser | api | cli',
    'checks.on_edit[0].run must be a command',
    'checks.on_edit[1].match is not a valid regular expression',
    'checks.verify[0].run must be a command',
    'git.blocked must be a list of git commands',
  ]);
});

test('configErrors: not an object', () => {
  assert.deepEqual(configErrors(null), ['the config must be an object']);
  assert.deepEqual(configErrors([]), ['the config must be an object']);
});

test('withoutDefaults: keeps only what differs from the defaults', () => {
  const defaults = { a: 1, nested: { x: 1, y: 2 }, list: [1, 2], other: { z: 0 } };
  const config = { a: 1, nested: { x: 1, y: 3 }, list: [1, 2], other: { z: 0 }, extra: 'e' };
  assert.deepEqual(withoutDefaults(config, defaults), { nested: { y: 3 }, extra: 'e' });
});

test('withoutDefaults: keeps what the project already set, even when equal to the default', () => {
  const defaults = { a: 1, nested: { x: 1, y: 2 }, list: [1] };
  const config = { a: 1, nested: { x: 1, y: 2 }, list: [1] };
  assert.deepEqual(withoutDefaults(config, defaults, { a: 1, nested: { x: 1 } }), { a: 1, nested: { x: 1 } });
  assert.deepEqual(withoutDefaults(config, defaults, { nested: {} }), { nested: {} });
});

test('withoutDefaults: a full default config written back is empty', () => {
  assert.deepEqual(withoutDefaults(defaultConfig(), defaultConfig()), {});
});

test('listSkills: forge, project, user and enabled plugin skills, first one found wins', (t) => {
  const home = withHome(t);
  const project = makeProject(t);
  const plugin = tempDir(t);
  const custom = tempDir(t);
  writeFile(project, '.claude/skills/review/SKILL.md', skillFile('review', 'Project review'));
  writeFile(project, '.claude/commands/deploy.md', '---\ndescription: Deploy it\n---\n');
  writeFile(home, '.claude/skills/review/SKILL.md', skillFile('review', 'User review'));
  writeFile(home, '.claude/skills/notes/SKILL.md', skillFile('notes', 'My notes'));
  writeFile(home, '.claude/skills/not-a-skill/README.md', 'nothing\n');
  writeFile(home, '.claude/commands/hello.md', 'no front matter\n');
  writeFile(plugin, 'skills/lint/SKILL.md', skillFile('lint', 'Lint'));
  writeFile(plugin, 'commands/fmt.md', '---\ndescription: Format\n---\n');
  writeFile(custom, '.claude-plugin/plugin.json', JSON.stringify({ skills: './only' }));
  writeFile(custom, 'only/SKILL.md', '---\ndescription: Only one\n---\n');
  writeFile(home, '.claude/plugins/installed_plugins.json', JSON.stringify({
    plugins: { 'tools@market': [{ installPath: plugin }], 'single@market': { installPath: custom }, 'forge@forge': [{ installPath: plugin }] },
  }));

  const skills = listSkills(project);
  const byName = Object.fromEntries(skills.map((s) => [s.name, s]));
  assert.equal(skills.length, new Set(skills.map((s) => s.name)).size);
  assert.equal(byName['forge:run'].origin, 'forge');
  assert.equal(byName['forge:run'].path, join(PLUGIN_ROOT, 'skills', 'run', 'SKILL.md'));
  assert.deepEqual(byName.review, { name: 'review', description: 'Project review', origin: 'project skills', path: join(project, '.claude', 'skills', 'review', 'SKILL.md') });
  assert.equal(byName.deploy.origin, 'project commands');
  assert.equal(byName.deploy.description, 'Deploy it');
  assert.equal(byName.notes.origin, 'user skills');
  assert.equal(byName.hello.origin, 'user commands');
  assert.equal(byName.hello.description, '');
  assert.equal(byName['not-a-skill'], undefined);
  assert.equal(byName['tools:lint'].origin, 'plugin tools');
  assert.equal(byName['tools:fmt'].origin, 'plugin tools commands');
  assert.equal(byName['single:only'].description, 'Only one');
  assert.ok(!skills.some((s) => s.origin === 'plugin forge'));
});

test('listSkills: plugins disabled in the user or project settings are left out', (t) => {
  const home = withHome(t);
  const project = makeProject(t);
  const a = tempDir(t);
  const b = tempDir(t);
  writeFile(a, 'skills/one/SKILL.md', skillFile('one', ''));
  writeFile(b, 'skills/two/SKILL.md', skillFile('two', ''));
  writeFile(home, '.claude/plugins/installed_plugins.json', JSON.stringify({ plugins: { 'a@m': [{ installPath: a }], 'b@m': [{ installPath: b }] } }));
  writeFile(home, '.claude/settings.json', JSON.stringify({ enabledPlugins: { 'a@m': false } }));
  writeFile(project, '.claude/settings.local.json', JSON.stringify({ enabledPlugins: { 'b@m': false } }));
  const names = listSkills(project).map((s) => s.name);
  assert.ok(!names.includes('a:one'));
  assert.ok(!names.includes('b:two'));
  assert.ok(listSkills(null).map((s) => s.name).includes('b:two'));
});

test('listSkills: without a project, an unreadable plugin index is ignored', (t) => {
  const home = withHome(t);
  writeFile(home, '.claude/plugins/installed_plugins.json', '{ broken');
  const skills = listSkills(null);
  assert.ok(skills.length > 0);
  assert.ok(skills.every((s) => s.origin === 'forge'));
});

test('listAgents: forge, project, user and plugin agents', (t) => {
  const home = withHome(t);
  const project = makeProject(t);
  const plugin = tempDir(t);
  writeFile(project, '.claude/agents/checker.md', '---\nname: checker\ndescription: Checks\n---\n');
  writeFile(home, '.claude/agents/checker.md', '---\nname: checker\ndescription: Mine\n---\n');
  writeFile(home, '.claude/agents/helper.md', 'no front matter\n');
  writeFile(plugin, 'agents/scout.md', '---\ndescription: Scouts\n---\n');
  writeFile(home, '.claude/plugins/installed_plugins.json', JSON.stringify({ plugins: { 'kit@m': [{ installPath: plugin }] } }));
  const byName = Object.fromEntries(listAgents(project).map((a) => [a.name, a]));
  assert.equal(byName['forge:evaluator'].origin, 'forge');
  assert.equal(byName.checker.description, 'Checks');
  assert.equal(byName.checker.origin, 'project');
  assert.equal(byName.helper.origin, 'yours');
  assert.equal(byName['kit:scout'].origin, 'plugin kit');
  assert.equal(byName['kit:scout'].description, 'Scouts');
});
