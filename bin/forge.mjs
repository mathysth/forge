#!/usr/bin/env node
// forge: the command you run in a terminal, outside Claude Code. It sets forge up in a project and
// manages it; the work on tickets itself happens in Claude Code (/forge:run).
//
//   forge install [--yes]   set up forge in the current project            cli/install.mjs
//   forge ui [--port N]     open the web app (in Docker; --no-docker: here)  scripts/ui.mjs
//   forge check             validate .forge/config.json and the workflows   cli/check.mjs
//   forge doctor            show which tools forge can use here             cli/check.mjs
//   forge add <file|url>    install a workflow someone shared with you      cli/add.mjs
//   forge update            update the Claude Code plugin and this command  cli/update.mjs
import { addWorkflow } from '../cli/add.mjs';
import { check, doctor } from '../cli/check.mjs';
import { install } from '../cli/install.mjs';
import { gitRoot, startEditor } from '../cli/shell.mjs';
import { update } from '../cli/update.mjs';

const argv = process.argv.slice(2);
const command = argv.find((a) => !a.startsWith('-'));

switch (command) {
  case 'install': await install({ yes: argv.includes('--yes') || argv.includes('-y') }); break;
  case 'ui': {
    const portAt = argv.indexOf('--port');
    await startEditor(gitRoot() || process.cwd(), portAt > -1 ? Number(argv[portAt + 1]) : 4747, { docker: !argv.includes('--no-docker') });
    break;
  }
  case 'check': check(); break;
  case 'doctor': doctor(); break;
  case 'add': await addWorkflow(argv); break;
  case 'update': update(); break;
  default:
    console.log(`forge — project harness for coding agents

  forge install [--yes]   set up forge in the current project (--yes: detected defaults)
  forge ui [--port N]     open the web app in your browser (runs in Docker; --no-docker to run it here)
  forge check             validate .forge/config.json and the project's workflows
  forge doctor            show which tools forge can use here
  forge add <file|url>    install a workflow someone shared with you (--name, --force)
  forge update            update the Claude Code plugin and the forge command`);
}
process.exit(0);
