// Small helpers shared by the command-line scripts in scripts/: how they stop on an error, print
// JSON and read their arguments. The skills call those scripts and read their output, so every
// script answers the same way: JSON or one line on stdout, the error on stderr with exit code 1.

export function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

export function printJson(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

// "done run 12 --verdict pass" → { positional: ['run', '12'], opts: { verdict: 'pass' } }.
// Every option takes the argument that follows it as its value.
export function parseArgs(args) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[++i];
    else positional.push(args[i]);
  }
  return { positional, opts };
}
