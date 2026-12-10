// What `forge install` can tell about a project on its own, before asking anything: the tracker
// (from the git remote), the base branch, the dev server URL (from the framework), the lint and type
// checks (from package.json and composer.json) and the untracked files a worktree needs (.env…).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, run } from './shell.mjs';

export function detect(root) {
  const pkg = readJson(join(root, 'package.json')) || {};
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const composer = readJson(join(root, 'composer.json')) || {};
  const composerDeps = { ...(composer.require || {}), ...(composer['require-dev'] || {}) };
  const remote = run('git', ['remote', 'get-url', 'origin'], { cwd: root }) || '';
  const { onEdit, verify } = checks(root, deps, composerDeps);
  return {
    tracker: /gitlab/i.test(remote) ? 'gitlab' : /github\.com/i.test(remote) ? 'github' : 'file',
    remote,
    repoPath: remote.replace(/\.git$/, '').replace(/^[a-z][a-z+.-]*:\/\/(?:[^@/]+@)?[^/]+\//i, '').replace(/^[^@/]+@[^:/]+:/, ''),
    base: baseBranch(root),
    url: devServerUrl(root, deps),
    onEdit,
    verify,
    // The install command of a fresh worktree is the user's to give: there is no way to guess it.
    envFiles: ['.env', '.env.local', '.env.development.local', '.env.test.local'].filter((f) => existsSync(join(root, f))),
  };
}

// origin's default branch, else the first of develop, main, master that exists, else main.
function baseBranch(root) {
  const head = run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: root });
  if (head) return head.replace(/^origin\//, '');
  const branches = (run('git', ['branch', '-a', '--format=%(refname:short)'], { cwd: root }) || '').split('\n').map((b) => b.replace(/^origin\//, ''));
  return ['develop', 'main', 'master'].find((b) => branches.includes(b)) || 'main';
}

function devServerUrl(root, deps) {
  if (existsSync(join(root, 'angular.json'))) return 'http://localhost:4200';
  if (deps.vite) return 'http://localhost:5173';
  if (deps.next || deps['react-scripts'] || deps.nuxt) return 'http://localhost:3000';
  return '';
}

// onEdit: run on each edited file by the check-edited hook. verify: run on the whole project before review.
function checks(root, deps, composerDeps) {
  const onEdit = [];
  const verify = [];
  if (deps.eslint) onEdit.push({ match: '\\.(ts|tsx|js|jsx|mjs|vue)$', run: 'npx eslint {file}', timeout: 60 });
  if (deps.prettier) onEdit.push({ match: '\\.(ts|tsx|js|jsx|vue|css|scss|html|json)$', run: 'npx prettier --check {file}', timeout: 30 });
  if (composerDeps['friendsofphp/php-cs-fixer']) onEdit.push({ match: '\\.php$', run: 'vendor/bin/php-cs-fixer fix --dry-run --diff {file}', timeout: 60 });
  const tsconfig = ['tsconfig.app.json', 'tsconfig.json'].find((f) => existsSync(join(root, f)));
  if (tsconfig && deps.typescript) verify.push({ name: 'typecheck', run: `npx tsc --noEmit -p ${tsconfig}` });
  if (deps['vue-tsc']) verify.push({ name: 'vue-typecheck', run: 'npx vue-tsc --noEmit' });
  if (composerDeps['phpstan/phpstan']) verify.push({ name: 'phpstan', run: 'vendor/bin/phpstan analyse --no-progress' });
  return { onEdit, verify };
}
