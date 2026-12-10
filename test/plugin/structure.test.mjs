import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { REPO } from '../helpers.mjs';

const PLUGIN = join(REPO, 'plugin');
const read = (file) => readFileSync(file, 'utf8');
const readJson = (file) => JSON.parse(read(file));

function walk(dir, keep) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return walk(path, keep);
    return keep(e.name) ? [path] : [];
  });
}

// The flat "key: value" lines of the leading "---" block; null when there is none.
function frontmatter(file) {
  const block = read(file).match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  if (!block) return null;
  const meta = {};
  for (const line of block[1].split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (m) meta[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2').trim();
  }
  return meta;
}

const skillDirs = readdirSync(join(PLUGIN, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
const agentFiles = readdirSync(join(PLUGIN, 'agents')).filter((f) => f.endsWith('.md')).map((f) => join(PLUGIN, 'agents', f));
const instructionFiles = [...skillDirs.map((d) => join(PLUGIN, 'skills', d, 'SKILL.md')), ...agentFiles];

// Paths under the plugin root as the skills write them: $FORGE/… (the workflow skill sets
// FORGE = ${CLAUDE_PLUGIN_ROOT}) or ${CLAUDE_PLUGIN_ROOT}/…, keeping only those that name a file.
function pluginRefs(files) {
  const refs = [];
  for (const file of files) {
    for (const [, path] of read(file).matchAll(/(?:\$FORGE|\$\{CLAUDE_PLUGIN_ROOT\}|\$CLAUDE_PLUGIN_ROOT)\/([\w./-]*\w\.\w+)/g)) {
      refs.push({ from: file.slice(REPO.length + 1), path });
    }
  }
  return refs;
}

test('structure: .claude-plugin/marketplace.json lists the plugin folder', () => {
  const market = readJson(join(REPO, '.claude-plugin', 'marketplace.json'));
  assert.equal(typeof market.name, 'string');
  assert.ok(market.name);
  assert.ok(market.owner?.name);
  assert.ok(Array.isArray(market.plugins) && market.plugins.length > 0);
  for (const plugin of market.plugins) {
    assert.ok(plugin.name, 'every plugin has a name');
    assert.ok(plugin.description, `${plugin.name} has a description`);
    assert.equal(typeof plugin.source, 'string');
    assert.ok(statSync(join(REPO, plugin.source)).isDirectory(), `${plugin.source} is a folder`);
  }
  assert.ok(market.plugins.some((p) => p.name === 'forge' && join(REPO, p.source) === PLUGIN));
});

test('structure: plugin/.claude-plugin/plugin.json names the plugin like the marketplace does', { skip: !existsSync(join(PLUGIN, '.claude-plugin', 'plugin.json')) && 'no plugin.json' }, () => {
  const manifest = readJson(join(PLUGIN, '.claude-plugin', 'plugin.json'));
  assert.equal(manifest.name, 'forge');
  assert.match(manifest.name, /^[a-z][a-z0-9-]*$/);
  assert.equal(typeof manifest.description, 'string');
  assert.ok(manifest.description);
  if (manifest.author !== undefined) assert.ok(manifest.author.name);
});

test('structure: plugin/hooks/hooks.json is valid and every command runs a file of the plugin', () => {
  const { hooks } = readJson(join(PLUGIN, 'hooks', 'hooks.json'));
  assert.ok(hooks && typeof hooks === 'object');
  const commands = [];
  for (const [event, groups] of Object.entries(hooks)) {
    assert.ok(['PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'Stop', 'SubagentStop', 'SessionStart', 'SessionEnd', 'Notification', 'PreCompact'].includes(event), `known event ${event}`);
    assert.ok(Array.isArray(groups));
    for (const group of groups) {
      assert.ok(Array.isArray(group.hooks) && group.hooks.length > 0, `${event} group has hooks`);
      if (group.matcher !== undefined) assert.doesNotThrow(() => new RegExp(group.matcher));
      for (const hook of group.hooks) {
        assert.equal(hook.type, 'command');
        assert.equal(typeof hook.command, 'string');
        if (hook.timeout !== undefined) assert.ok(Number.isInteger(hook.timeout) && hook.timeout > 0);
        commands.push(hook.command);
      }
    }
  }
  assert.ok(commands.length > 0);
  for (const command of commands) {
    const files = [...command.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"'\s]+)/g)].map((m) => m[1]);
    assert.ok(files.length > 0, `${command} runs a file of the plugin`);
    for (const file of files) assert.ok(existsSync(join(PLUGIN, file)), `${command}: plugin/${file} exists`);
  }
});

test('structure: every skill has frontmatter with its folder name and a description', () => {
  assert.ok(skillDirs.length > 0);
  for (const dir of skillDirs) {
    const file = join(PLUGIN, 'skills', dir, 'SKILL.md');
    assert.ok(existsSync(file), `skills/${dir}/SKILL.md exists`);
    const meta = frontmatter(file);
    assert.ok(meta, `skills/${dir}/SKILL.md starts with a --- block`);
    assert.equal(meta.name, dir, `skills/${dir}: name`);
    assert.ok(meta.description, `skills/${dir}: description`);
  }
});

test('structure: every agent has frontmatter with its file name and a description', () => {
  assert.ok(agentFiles.length > 0);
  for (const file of agentFiles) {
    const meta = frontmatter(file);
    assert.ok(meta, `${basename(file)} starts with a --- block`);
    assert.equal(meta.name, basename(file, '.md'));
    assert.ok(meta.description, `${basename(file)}: description`);
  }
});

test('structure: every scripts/, hooks/ and templates/ path the skills and agents use exists', () => {
  const refs = pluginRefs(instructionFiles).filter((r) => /^(scripts|hooks|templates)\//.test(r.path));
  assert.ok(refs.some((r) => r.path.startsWith('scripts/')), 'the skills call forge scripts');
  const missing = refs.filter((r) => !existsSync(join(PLUGIN, r.path)));
  assert.deepEqual(missing, []);
});

test('structure: every other plugin path the skills and agents use exists', () => {
  const missing = pluginRefs(instructionFiles).filter((r) => !/^(scripts|hooks|templates)\//.test(r.path) && !existsSync(join(PLUGIN, r.path)));
  assert.deepEqual(missing, []);
});

test('structure: every forge:<name> skill a shipped workflow template uses exists', () => {
  const dir = join(PLUGIN, 'templates', 'workflows');
  const templates = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(templates.length > 0);
  for (const file of templates) {
    const text = read(join(dir, file));
    const workflow = JSON.parse(text);
    assert.ok(Array.isArray(workflow.steps), `${file} has steps`);
    const names = new Set([...text.matchAll(/forge:([a-z][a-z0-9-]*)/g)].map((m) => m[1]));
    for (const name of names) assert.ok(skillDirs.includes(name), `${file}: forge:${name} is a skill of the plugin`);
  }
});

test('structure: every forge:<name> the skills and agents mention is a skill or an agent of the plugin', () => {
  const agents = agentFiles.map((f) => basename(f, '.md'));
  const unknown = new Set();
  for (const file of instructionFiles) {
    for (const [, name] of read(file).matchAll(/\bforge:([a-z][a-z0-9-]*)/g)) {
      if (!skillDirs.includes(name) && !agents.includes(name)) unknown.add(`${file.slice(REPO.length + 1)}: forge:${name}`);
    }
  }
  assert.deepEqual([...unknown], []);
});

test('structure: every script of the plugin and the CLI parses (node --check)', async () => {
  const files = [
    ...walk(join(PLUGIN, 'scripts'), (n) => n.endsWith('.mjs')),
    ...walk(join(PLUGIN, 'hooks'), (n) => n.endsWith('.mjs')),
    ...walk(join(REPO, 'cli'), (n) => n.endsWith('.mjs')),
    ...walk(join(REPO, 'bin'), (n) => n.endsWith('.mjs')),
  ];
  assert.ok(files.length > 10);
  const run = promisify(execFile);
  const failed = [];
  await Promise.all(files.map((file) => run(process.execPath, ['--check', file]).catch((err) => failed.push(`${file}: ${err.stderr}`))));
  assert.deepEqual(failed, []);
});

const hasClaude = spawnSync('sh', ['-c', 'command -v claude'], { stdio: 'ignore' }).status === 0;

test('structure: claude plugin validate accepts the plugin', { skip: !hasClaude && 'the claude executable is not on PATH', timeout: 120000 }, () => {
  const res = spawnSync('claude', ['plugin', 'validate', 'plugin'], { cwd: REPO, encoding: 'utf8', timeout: 110000 });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
});
