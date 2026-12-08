<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import { Copy } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { api } from '../lib/api';
import { frontMatter, renderMarkdown, type TocEntry } from '../lib/markdown';
import { toast } from '../lib/toast';

const props = defineProps<{ name: string }>();
const emit = defineEmits<{ close: [] }>();
const html = ref('');
const toc = ref<TocEntry[]>([]);
const path = ref('');
const meta = ref<Record<string, string>>({});
const failure = ref('');

watchEffect(async () => {
  try {
    const skill = await api.skill(props.name);
    const parsed = frontMatter(skill.content);
    const entries: TocEntry[] = [];
    html.value = renderMarkdown(parsed.body, entries);
    toc.value = entries;
    meta.value = parsed.meta;
    path.value = skill.path;
  } catch (err) {
    failure.value = (err as Error).message;
  }
});

async function copyPath() {
  await navigator.clipboard.writeText(path.value);
  toast('Path copied');
}
const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
</script>

<template>
  <Modal :title="name" wide @close="emit('close')">
    <p v-if="failure" class="error">{{ failure }}</p>
    <template v-else>
      <p class="muted">{{ meta.description }}</p>
      <button v-if="path" class="btn ghost sm path" title="Copy the path to edit this skill" @click="copyPath"><Copy :size="14" /><code>{{ path }}</code></button>
      <div class="reader">
        <nav v-if="toc.length">
          <a v-for="t in toc" :key="t.id" :class="'l' + t.level" @click="jump(t.id)">{{ t.text }}</a>
        </nav>
        <article class="prose" v-html="html" />
      </div>
    </template>
  </Modal>
</template>

<style scoped>
.path { margin: 4px 0 12px; max-width: 100%; }
.path code { overflow: hidden; text-overflow: ellipsis; }
.reader { display: grid; grid-template-columns: 200px 1fr; gap: 24px; }
nav { position: sticky; top: 0; align-self: start; display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
nav a { color: var(--muted); cursor: pointer; }
nav a:hover { color: var(--text); }
nav a.l3 { padding-left: 12px; }
</style>
