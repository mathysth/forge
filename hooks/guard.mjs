#!/usr/bin/env node
// guard.mjs: Claude Code runs this hook before every Bash command and every file edit (hooks.json,
// PreToolUse). It only acts in projects that have .forge/config.json, and blocks two things:
//   - the git commands listed in config git.blocked (chosen at forge install: force push,
//     reset --hard…), even inside "bash -c" or "eval";
//   - hand edits of the run files that scripts own once they exist: contract.json (contract.mjs),
//     state.json (run.mjs), ticket.json (ticket.mjs);
//   - in the forge evaluator subagent, any edit outside the runs folder and any git command that
//     changes the checkout: an evaluator that fixes what it judges is no longer a check.
// Exit code 2 blocks the action and shows stderr to the agent; exit 0 lets it through. When the hook
// itself fails, it lets the action through rather than block the user's work.
import { existsSync } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';
import { findProjectRoot, loadConfig, readStdinJson } from '../scripts/lib/config.mjs';

const input = readStdinJson();
const toolInput = input.tool_input || {};
const cwd = input.cwd || process.cwd();
// Claude Code names the subagent a hook fires in; a plugin agent may come with its plugin prefix.
const inEvaluator = /(^|:)evaluator$/.test(String(input.agent_type || ''));
const CHANGES_CHECKOUT = ['commit', 'checkout', 'switch', 'restore', 'reset', 'stash', 'apply', 'am', 'add', 'rm', 'mv', 'merge', 'rebase', 'cherry-pick', 'revert', 'clean', 'push'];

try {
  if (input.tool_name === 'Bash') checkCommand(String(toolInput.command || ''));
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(input.tool_name)) checkEdit(toolInput.file_path || toolInput.notebook_path);
} catch (err) {
  process.stderr.write(`forge guard: skipped (${err.message})\n`);
}
process.exit(0);

function checkCommand(command) {
  const root = findProjectRoot(cwd);
  if (!root) return;
  // Quoted text is not a command: `git log --grep "push"` must pass.
  const unquoted = command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
  // Unless it is run by a shell: `bash -c "git push"`.
  const runsAShell = /\b(?:sh|bash|zsh|eval)\b/.test(command);
  const blocked = loadConfig(root).git?.blocked || [];
  if (inEvaluator) {
    for (const verb of CHANGES_CHECKOUT) {
      if (gitCommandRegex(verb).test(unquoted)) block(`an evaluator does not change the checkout ("git ${verb}"). Report the finding; the fix step changes the code.`);
    }
  }
  for (const pattern of blocked) {
    const re = gitCommandRegex(pattern);
    if (re.test(unquoted) || (runsAShell && re.test(command.replace(/['"]/g, ' ')))) {
      block(`"git ${pattern}" is blocked in this project (.forge/config.json → git.blocked). Ask the user to run it, or to remove it from the list.`);
    }
  }
}

function checkEdit(filePath) {
  if (!filePath) return;
  const file = resolve(cwd, filePath);
  const root = findProjectRoot(dirname(file));
  if (!root) return;
  const runsDir = resolve(root, loadConfig(root).paths?.runs || '.forge/runs') + sep;
  if (inEvaluator && !file.startsWith(runsDir)) block('an evaluator only writes its report in the run folder. Report the finding; the fix step changes the code.');
  if (!file.startsWith(runsDir)) return;
  const name = basename(file);
  if (name === 'contract.json' && existsSync(file)) block('contract.json is append-only through the script. Use contract.mjs set|amend (see the forge skills).');
  if (name === 'state.json') block('state.json is owned by run.mjs. Use run.mjs done|answered|resume.');
  if (name === 'ticket.json' && existsSync(file)) block('ticket.json is the fetched source of truth. Re-run ticket.mjs fetch instead of editing it.');
}

// "reset --hard" matches `git reset --hard`, `git -C dir reset --hard HEAD` or `x && git reset --hard`,
// with other options allowed between the words, but not `git log --grep reset`.
function gitCommandRegex(pattern) {
  const words = pattern.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const gitOptions = '(\\s+-[^\\s]+(\\s+[^-\\s][^\\s]*)?)*';
  return new RegExp(`(^|[;&|(\\s])git${gitOptions}\\s+${words.join('\\s+(?:[^;&|]*\\s+)?')}(?=$|[\\s;&|)])`);
}

function block(message) {
  process.stderr.write(`forge guard: ${message}\n`);
  process.exit(2);
}
