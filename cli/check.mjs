// `forge check` and `forge doctor`: is this project's setup valid, and which tools can forge use here.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SCRIPTS, c, gitRoot, has, isPluginInstalled, readJson, run } from './shell.mjs';

// The config is valid JSON and every workflow passes validation. Exit 1 otherwise.
export function check() {
  const root = gitRoot() || process.cwd();
  if (!existsSync(join(root, '.forge', 'config.json'))) {
    console.log(c.red('No .forge/config.json. Run forge install.'));
    process.exit(1);
  }
  const config = readJson(join(root, '.forge', 'config.json'));
  console.log(config ? c.green('✓ config.json is valid JSON') : c.red('✗ config.json is not valid JSON'));
  const workflows = spawnSync(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'check'], { cwd: root, stdio: 'inherit' });
  process.exit(config && workflows.status === 0 ? 0 : 1);
}

// One line per tool: ✓ ready, · missing, with how to get it.
export function doctor() {
  const root = gitRoot();
  const line = (ready, label, hint = '') => console.log(`${ready ? c.green('✓') : c.yellow('·')} ${label}${hint ? c.dim(`  ${hint}`) : ''}`);
  line(has('claude'), 'claude CLI');
  line(isPluginInstalled() === true, 'forge plugin in Claude Code', 'forge install');

  const config = root ? readJson(join(root, '.forge', 'config.json')) : null;
  const trackerLine = (name, label, cliReady, apiReady, hint) => {
    // Without a project, every tracker is listed; in a project, only the ones it uses.
    if (config && name !== config.tickets?.source && !config.tickets?.[name]) return;
    const via = config?.tickets?.[name]?.via || (name === 'gitlab' || name === 'github' ? 'cli' : 'api');
    if (via === 'mcp') return line(true, `${label} via MCP (${config.tickets[name].mcp_server || name})`, 'connection is checked by the agent at intake');
    line(via === 'cli' ? cliReady : apiReady, `${label} via ${via}`, hint);
  };
  trackerLine('gitlab', 'GitLab', has('glab'), Boolean(process.env[config?.tickets?.gitlab?.token_env || 'GITLAB_TOKEN']), 'glab auth login, a GITLAB_TOKEN with via "api", or via "mcp" in config');
  trackerLine('github', 'GitHub', has('gh'), Boolean(process.env[config?.tickets?.github?.token_env || 'GITHUB_TOKEN']), 'gh auth login, a GITHUB_TOKEN with via "api", or via "mcp" in config');
  trackerLine('linear', 'Linear', false, Boolean(process.env.LINEAR_API_KEY), 'LINEAR_API_KEY, or via "mcp" in config');
  trackerLine('jira', 'Jira', false, Boolean(process.env.JIRA_EMAIL && process.env.JIRA_API_TOKEN), 'JIRA_EMAIL + JIRA_API_TOKEN, or via "mcp" in config');
  line(has('graphify'), 'graphify', 'uv tool install graphifyy');
  if (!root) return;

  line(existsSync(join(root, '.forge', 'config.json')), '.forge/config.json', 'forge install');
  const workflows = JSON.parse(run(process.execPath, [join(SCRIPTS, 'workflow.mjs'), 'list'], { cwd: root }) || '[]');
  line(workflows.length > 0, `workflows: ${workflows.map((w) => `${w.name}${w.default ? ' (default)' : ''}`).join(', ') || 'none'}`, '/forge:workflow or forge ui');
  if (config?.worktree?.enabled) line(true, `worktrees: one per ticket in ${config.worktree.dir || '.forge/worktrees'}`, config.worktree.setup ? `then ${config.worktree.setup}` : '');
  line(existsSync(join(root, 'graphify-out', 'graph.json')), 'graphify-out/graph.json', 'graphify extract . --code-only');
}
