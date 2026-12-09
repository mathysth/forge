<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watchEffect } from 'vue';
import { BookOpen, Copy, FileText, LoaderCircle, Terminal } from 'lucide-vue-next';
import Drawer from './Drawer.vue';
import { api } from '../lib/api';
import { frontMatter, renderMarkdown, type TocEntry } from '../lib/markdown';
import { toast } from '../lib/toast';

const props = withDefaults(defineProps<{ name: string; kind?: 'skill' | 'agent' }>(), { kind: 'skill' });
const emit = defineEmits<{ close: [] }>();
const html = ref('');
const title = ref('');
const toc = ref<TocEntry[]>([]);
const path = ref('');
const meta = ref<Record<string, string>>({});
const failure = ref('');
const loading = ref(true);
const active = ref('');
const article = ref<HTMLElement | null>(null);
let scroller: HTMLElement | null = null;

const origin = computed(() => {
  const prefix = props.name.includes(':') ? props.name.split(':')[0] : '';
  const noun = props.kind === 'agent' ? 'agent' : 'skill';
  return prefix === 'forge' ? `forge ${noun}` : prefix ? `From the ${prefix} plugin` : `Your ${noun}`;
});
const command = computed(() => `/${props.name}${meta.value['argument-hint'] ? ` ${meta.value['argument-hint']}` : ''}`);
const extras = computed(() => Object.entries(meta.value).filter(([k]) => !['name', 'description', 'argument-hint'].includes(k)));
const LABELS: Record<string, string> = { tools: 'Tools it can use', model: 'Model', color: 'Color' };
const minutes = computed(() => Math.max(1, Math.round(html.value.replace(/<[^>]+>/g, ' ').split(/\s+/).length / 220)));
const showToc = computed(() => toc.value.length >= 3);

function spy() {
  if (!scroller) return;
  const top = scroller.getBoundingClientRect().top + 24;
  let current = toc.value[0]?.id ?? '';
  for (const t of toc.value) {
    const el = document.getElementById(t.id);
    if (el && el.getBoundingClientRect().top <= top) current = t.id;
  }
  active.value = current;
}

watchEffect(async () => {
  loading.value = true;
  try {
    const skill = await (props.kind === 'agent' ? api.agent(props.name) : api.skill(props.name));
    const parsed = frontMatter(skill.content);
    const entries: TocEntry[] = [];
    const body = await renderMarkdown(parsed.body, entries);
    // The file's own top heading becomes the page title instead of a second, smaller one.
    const h1 = body.match(/^\s*<h1[^>]*>([\s\S]*?)<\/h1>/);
    title.value = h1 ? h1[1].replace(/<[^>]+>/g, '') : props.name;
    html.value = h1 ? body.slice(h1[0].length) : body;
    toc.value = entries;
    meta.value = parsed.meta;
    path.value = skill.path;
  } catch (err) {
    failure.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
  await nextTick();
  scroller?.removeEventListener('scroll', spy);
  scroller = article.value?.closest('.body') ?? null;
  scroller?.addEventListener('scroll', spy, { passive: true });
  spy();
});
onUnmounted(() => scroller?.removeEventListener('scroll', spy));

async function copy(text: string, what: string) {
  await navigator.clipboard.writeText(text);
  toast(`${what} copied`);
}
function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  active.value = id;
}
</script>

<template>
  <Drawer :title="name" :subtitle="`${origin} · ${minutes} min read`" :width="showToc ? 1040 : 860" @close="emit('close')">
    <template #icon><span class="tile"><BookOpen :size="18" /></span></template>
    <p v-if="failure" class="error">{{ failure }}</p>
    <div v-else-if="loading" class="loading"><LoaderCircle :size="22" class="spin" /></div>
    <div v-else class="reader" :class="{ 'with-toc': showToc }">
      <article ref="article" class="doc">
        <header class="intro">
          <span class="kicker">{{ origin }}</span>
          <h1>{{ title }}</h1>
          <p v-if="meta.description" class="lead">{{ meta.description }}</p>
          <dl class="meta">
            <div v-if="kind === 'skill'">
              <dt><Terminal :size="14" />Run it with</dt>
              <dd><code>{{ command }}</code><button class="icon-btn" title="Copy" @click="copy(command, 'Command')"><Copy :size="13" /></button></dd>
            </div>
            <div v-if="path">
              <dt><FileText :size="14" />File</dt>
              <dd><code class="path">{{ path }}</code><button class="icon-btn" title="Copy the path to edit this skill" @click="copy(path, 'Path')"><Copy :size="13" /></button></dd>
            </div>
            <div v-for="[k, v] in extras" :key="k">
              <dt>{{ LABELS[k] ?? k }}</dt>
              <dd>{{ v }}</dd>
            </div>
          </dl>
        </header>
        <div class="prose" v-html="html" />
      </article>
      <nav v-if="showToc" class="toc">
        <span class="toc-title">On this page</span>
        <a v-for="t in toc" :key="t.id" :class="['l' + t.level, { on: active === t.id }]" @click="jump(t.id)">{{ t.text }}</a>
      </nav>
    </div>
  </Drawer>
</template>

<style scoped>
.tile { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; background: #fff0e8; color: var(--brand); }
.loading { display: grid; place-items: center; padding: 80px; color: var(--muted); }
.spin { animation: spin 1.2s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.reader { display: grid; grid-template-columns: minmax(0, 700px); justify-content: center; padding: 12px 8px 64px; }
.reader.with-toc { grid-template-columns: minmax(0, 700px) 200px; gap: 48px; }
.doc { min-width: 0; }
.intro { margin-bottom: 32px; }
.kicker { font-size: 12px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--brand); }
.intro h1 { margin: 8px 0 12px; font-size: 28px; line-height: 1.25; letter-spacing: -.01em; }
.lead { margin: 0 0 22px; font-size: 16.5px; line-height: 1.65; color: var(--muted); }
.meta { margin: 0; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.meta > div { display: grid; grid-template-columns: 130px minmax(0, 1fr); align-items: center; gap: 12px; padding: 9px 14px; border-top: 1px solid var(--border); }
.meta > div:first-child { border-top: 0; }
.meta dt { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
.meta dd { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; font-size: 13px; }
.meta code { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta .path { color: var(--muted); }
.icon-btn { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
.icon-btn:hover { background: var(--hover); color: var(--text); }
.doc .prose { font-size: 15px; line-height: 1.75; }
.doc .prose :deep(h2) { margin-top: 2.2em; }
.doc .prose :deep(li) { margin: .45em 0; }
.doc .prose :deep(ol), .doc .prose :deep(ul) { padding-left: 1.5em; }
.toc { position: sticky; top: 0; align-self: start; display: flex; flex-direction: column; gap: 2px; max-height: calc(100vh - 120px); overflow: auto; padding-left: 14px; border-left: 1px solid var(--border); font-size: 13px; }
.toc-title { margin-bottom: 6px; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.toc a { display: block; padding: 3px 0; color: var(--muted); cursor: pointer; line-height: 1.4; }
.toc a:hover { color: var(--text); }
.toc a.l3 { padding-left: 12px; font-size: 12.5px; }
.toc a.on { color: var(--primary); font-weight: 600; }
</style>
