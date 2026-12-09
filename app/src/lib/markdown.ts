// Markdown for SKILL.md files and run reports: markdown-it for the text, Shiki for code blocks.
import MarkdownIt from 'markdown-it';
import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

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

export interface TocEntry {
  id: string;
  level: number;
  text: string;
}

const ALIASES: Record<string, string> = { sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', ts: 'typescript', js: 'javascript', yml: 'yaml', md: 'markdown', jsonc: 'json', html: 'html' };
let highlighter: Promise<HighlighterCore> | null = null;
function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
    langs: [
      import('shiki/langs/bash.mjs'), import('shiki/langs/json.mjs'), import('shiki/langs/typescript.mjs'), import('shiki/langs/javascript.mjs'),
      import('shiki/langs/php.mjs'), import('shiki/langs/yaml.mjs'), import('shiki/langs/markdown.mjs'), import('shiki/langs/vue.mjs'),
      import('shiki/langs/html.mjs'), import('shiki/langs/css.mjs'), import('shiki/langs/diff.mjs'), import('shiki/langs/sql.mjs'),
    ],
    engine: createJavaScriptRegexEngine(),
  });
  return highlighter;
}

function codeBlock(hl: HighlighterCore, code: string, info: string) {
  const lang = ALIASES[info] ?? info;
  const body = lang && hl.getLoadedLanguages().includes(lang)
    ? hl.codeToHtml(code, { lang, themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false })
    : `<pre class="shiki"><code>${esc(code)}</code></pre>`;
  return `<div class="code">${info ? `<span class="lang">${esc(info)}</span>` : ''}${body}</div>`;
}

export async function renderMarkdown(md: string, toc: TocEntry[] = []): Promise<string> {
  const hl = await getHighlighter();
  const it = new MarkdownIt({ html: false, linkify: true, typographer: true });
  it.renderer.rules.fence = (tokens, i) => codeBlock(hl, tokens[i].content.replace(/\n$/, ''), tokens[i].info.trim().split(/\s+/)[0] ?? '');
  it.renderer.rules.code_block = (tokens, i) => codeBlock(hl, tokens[i].content.replace(/\n$/, ''), '');
  it.renderer.rules.link_open = (tokens, i, options, _env, self) => {
    tokens[i].attrSet('target', '_blank');
    tokens[i].attrSet('rel', 'noopener');
    return self.renderToken(tokens, i, options);
  };
  it.renderer.rules.table_open = () => '<div class="table"><table>';
  it.renderer.rules.table_close = () => '</table></div>';
  it.core.ruler.push('toc', (state) => {
    state.tokens.forEach((token, i) => {
      if (token.type !== 'heading_open') return;
      const id = `s-${toc.length}-${i}`;
      token.attrSet('id', id);
      const level = Number(token.tag.slice(1));
      if (level === 2 || level === 3) toc.push({ id, level, text: state.tokens[i + 1].content.replace(/[`*]/g, '') });
    });
  });
  return it.render(md);
}
