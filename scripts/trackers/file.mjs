// Tickets written as Markdown files in the repository (tickets.file.dir, .forge/tickets/ by default):
// <id>.md, whose first "# " heading is the title. Handy without a tracker, or to try forge out.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

// ref: an id (12, #12, 12.md) looked up in the tickets folder, or the path of any Markdown file.
export function fetchTicket(ref, cfg, root) {
  const dir = ticketsDir(cfg, root);
  const id = String(ref).replace(/^#/, '').replace(/\.md$/, '');
  const candidates = [join(dir, `${id}.md`), String(ref)];
  const path = candidates.find((p) => existsSync(p));
  if (!path) throw new Error(`ticket file not found: ${candidates[0]}`);
  const raw = readFileSync(path, 'utf8');
  const title = raw.match(/^#\s+(.+)$/m)?.[1] || basename(path, '.md');
  return { source: 'file', id: basename(path, '.md'), url: path, title, body: raw, state: 'open', labels: [], assignees: [], milestone: null, comments: [], links: [] };
}

export function listTickets(opts, cfg, root) {
  const dir = ticketsDir(cfg, root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const { id, title, url } = fetchTicket(f, cfg, root);
    return { id, title, url };
  });
}

const ticketsDir = (cfg, root) => join(root, cfg.file?.dir || '.forge/tickets');
