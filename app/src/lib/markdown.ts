// Enough Markdown to read a SKILL.md: front matter, headings (with a table of contents), lists,
// tables, fenced code, quotes, inline code, bold, italics and links. Everything is escaped first.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function frontMatter(md: string): { meta: Record<string, string>; body: string } {
  const text = md.replace(/\r/g, '');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  let key: string | null = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (kv) {
      key = kv[1];
      meta[key] = kv[2];
    } else if (key) meta[key] += ` ${line.trim()}`;
  }
  for (const k of Object.keys(meta)) meta[k] = meta[k].replace(/^[>|]-?\s*/, '').trim().replace(/^"([\s\S]*)"$/, '$1').replace(/^'([\s\S]*)'$/, '$1');
  return { meta, body: text.slice(m[0].length) };
}

function inline(t: string): string {
  const codes: string[] = [];
  let h = esc(t).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, url) => (/^https?:/.test(url) ? `<a href="${url}" target="_blank" rel="noopener">${txt}</a>` : `<code>${txt}</code>`));
  return h.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${codes[Number(n)]}</code>`);
}

export interface TocEntry {
  id: string;
  level: number;
  text: string;
}

export function renderMarkdown(md: string, toc: TocEntry[] = []): string {
  const lines = md.split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const flush = () => {
    flushPara();
    flushList();
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre>${esc(code.join('\n'))}</pre>`);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      flush();
      const level = h[1].length;
      const id = `s-${toc.length}`;
      if (level === 2 || level === 3) toc.push({ id, level, text: h[2].replace(/[`*]/g, '') });
      out.push(`<h${level} id="${id}">${inline(h[2])}</h${level}>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      flush();
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      let html = `<table><thead><tr>${cells(l).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>`;
      i++;
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) html += `<tr>${cells(lines[++i]).map((c) => `<td>${c}</td>`).join('')}</tr>`;
      out.push(`${html}</tbody></table>`);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) {
      flush();
      out.push('<hr>');
      continue;
    }
    const q = l.match(/^\s*>\s?(.*)/);
    if (q) {
      flush();
      out.push(`<blockquote>${inline(q[1])}</blockquote>`);
      continue;
    }
    const li = l.match(/^(\s*)([-*]|\d+[.)])\s+(.*)/);
    if (li) {
      flushPara();
      const kind = /\d/.test(li[2]) ? 'ol' : 'ul';
      const sub = li[1].length >= 2;
      if (!sub && list !== kind) {
        flushList();
        out.push(`<${kind}>`);
        list = kind;
      }
      if (!list) {
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li${sub ? ' class="sub"' : ''}>${inline(li[3])}`);
      continue;
    }
    if (!l.trim()) {
      flush();
      continue;
    }
    if (list && /^\s+\S/.test(l)) {
      out[out.length - 1] += ` ${inline(l.trim())}`;
      continue;
    }
    flushList();
    para.push(l.trim());
  }
  flush();
  return out.join('\n');
}
