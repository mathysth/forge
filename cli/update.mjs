// `forge update`: bring forge up to date. The Claude Code plugin has no version number in its
// manifest, so Claude Code versions it by commit and an update brings the latest commit. The forge
// command itself is updated the way it was installed: npm (global), git pull (a clone), or nothing
// to do (npx always runs the latest).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PLUGIN_ROOT, c, readJson, run } from './shell.mjs';

export function update() {
  const pluginUpdated = updatePlugin();
  updateCommand();
  if (pluginUpdated) console.log(c.green('✓ Done. In a Claude Code session that is already open, run /reload-plugins.'));
}

// Every place the plugin is installed (user scope, or per project), each updated in its own scope.
function updatePlugin() {
  if (!run('claude', ['--version'])) {
    console.log(c.yellow('! claude not found: update the plugin from Claude Code with /plugin'));
    return false;
  }
  const installs = readJson(join(homedir(), '.claude', 'plugins', 'installed_plugins.json'))?.plugins?.['forge@forge'] || [];
  if (!installs.length) {
    console.log(c.dim('  The forge plugin is not installed in Claude Code: forge install adds it.'));
    return false;
  }
  spawnSync('claude', ['plugin', 'marketplace', 'update', 'forge'], { stdio: 'inherit' });
  let updated = false;
  for (const install of installs) {
    const cwd = install.projectPath && existsSync(install.projectPath) ? install.projectPath : homedir();
    const result = spawnSync('claude', ['plugin', 'update', 'forge@forge', '--scope', install.scope], { cwd, stdio: 'inherit' });
    updated ||= result.status === 0;
  }
  return updated;
}

function updateCommand() {
  if (existsSync(join(PLUGIN_ROOT, '.git'))) {
    console.log(c.dim(`  The forge command runs from your clone ${PLUGIN_ROOT}: git pull there to update it.`));
  } else if (PLUGIN_ROOT.includes(join('lib', 'node_modules'))) {
    console.log('Updating the forge command…');
    const result = spawnSync('npm', ['install', '-g', 'github:mathysth/forge'], { stdio: 'inherit' });
    if (result.status !== 0) console.log(c.red('✗ npm install -g github:mathysth/forge failed'));
  } else {
    console.log(c.dim('  npx github:mathysth/forge always runs the latest version.'));
  }
}
