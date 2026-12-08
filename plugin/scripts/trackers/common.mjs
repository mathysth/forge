// Helpers shared by the trackers in this folder.
import { execFileSync } from 'node:child_process';

// Runs a tracker CLI (glab, gh) and returns its stdout. Throws a readable error when the CLI is
// missing or fails.
export function sh(bin, args, cwd) {
  try {
    return execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`${bin} is not installed or not on PATH`);
    throw new Error(`${bin} ${args.join(' ')} failed: ${(err.stderr || err.message).trim()}`);
  }
}

// 123, #123, or a URL ending in issues/123, work_items/123 or pull/123.
export function issueNumber(ref) {
  const m = String(ref).match(/(?:issues|work_items|pull)\/(\d+)|^#?(\d+)$/);
  if (!m) throw new Error(`cannot read an issue number from "${ref}"`);
  return m[1] || m[2];
}

// ABC-123, alone or inside a URL (Linear, Jira).
export const issueKey = (ref) => String(ref).match(/([A-Z][A-Z0-9]+-\d+)/)?.[1];

// The branch name a ticket suggests when its tracker has none: "<id>-<title in ascii-kebab-case>".
export function slugBranch(id, title) {
  const slug = String(title || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${id}-${slug}`.slice(0, 100).replace(/-+$/, '');
}

// GET on a tracker's REST API with the token read from an env var; parsed JSON, or a readable error.
export async function getJson(url, headers, tokenEnv) {
  if (!process.env[tokenEnv]) throw new Error(`${tokenEnv} is not set: export it with an API token, or set "via" to "cli" or "mcp"`);
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
