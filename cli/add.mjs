// `forge add <file|url> [--name <name>] [--force]`: install a workflow a colleague exported (the
// editor's Export button) into this project. A GitHub "blob" link is read from its raw version.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { WORKFLOW_NAME, listWorkflows, ruleTargetErrors, saveWorkflow, validateWorkflow } from '../plugin/scripts/lib/workflow.mjs';
import { c, gitRoot } from './shell.mjs';

export async function addWorkflow(argv) {
  const root = gitRoot() || process.cwd();
  if (!existsSync(join(root, '.forge', 'config.json'))) stop(c.red('No .forge/config.json. Run forge install first.'));
  const source = argv[argv.indexOf('add') + 1];
  if (!source || source.startsWith('-')) stop('usage: forge add <file|url> [--name <name>] [--force]');

  const content = await download(source);
  let workflow;
  try {
    workflow = JSON.parse(content);
  } catch {
    stop(c.red(`${source} is not a workflow (not JSON)`));
  }
  const nameAt = argv.indexOf('--name');
  const name = (nameAt > -1 ? argv[nameAt + 1] : workflow.name || basename(source).replace(/\.json$/, '')).toLowerCase();
  if (!WORKFLOW_NAME.test(name)) stop(c.red(`"${name}" is not a valid workflow name: use --name with lowercase letters, digits and dashes`));
  const errors = validateWorkflow(workflow);
  if (errors.length) stop(c.red(`Not installed, the workflow is invalid:\n- ${errors.join('\n- ')}`));
  if (listWorkflows(root).some((w) => w.name === name) && !argv.includes('--force')) {
    stop(c.yellow(`A workflow named ${name} already exists. Use --name <other> to keep both, or --force to replace it.`));
  }

  const path = saveWorkflow(root, name, workflow);
  console.log(c.green(`✓ workflow ${name} installed in ${path.replace(root + '/', '')}`));
  const otherSkills = [...new Set((workflow.steps || []).map((s) => s.skill))].filter((k) => !k.startsWith('forge:'));
  if (otherSkills.length) console.log(c.dim(`  It uses these skills, install them if you don't have them: ${otherSkills.join(', ')}`));
  for (const warning of ruleTargetErrors(workflow, name, root)) console.log(c.yellow(`  ! ${warning}`));
}

async function download(source) {
  if (/^https?:\/\//.test(source)) {
    const url = source.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/');
    const res = await fetch(url);
    if (!res.ok) stop(c.red(`Cannot download ${url}: HTTP ${res.status}`));
    return res.text();
  }
  if (!existsSync(resolve(source))) stop(c.red(`No file ${source}`));
  return readFileSync(resolve(source), 'utf8');
}

function stop(message) {
  console.log(message);
  process.exit(1);
}
