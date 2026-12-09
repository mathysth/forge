<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { BookOpen, Star } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { favorites, toggleFavorite } from '../lib/favorites';
import type { Skill } from '../lib/types';

const props = defineProps<{ skills: Skill[]; title: string; prefer?: RegExp }>();
const emit = defineEmits<{ pick: [name: string]; read: [name: string]; close: [] }>();
const query = ref('');
const search = ref<HTMLInputElement>();
onMounted(() => search.value?.focus());

const groups = computed(() => {
  const q = query.value.trim().toLowerCase();
  const list = props.skills.filter((s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q));
  if (props.prefer) list.sort((a, b) => Number(props.prefer!.test(b.name)) - Number(props.prefer!.test(a.name)));
  const out: [string, Skill[]][] = [];
  const favs = list.filter((s) => favorites.value.has(s.name));
  if (favs.length) out.push(['Favorites', favs]);
  for (const s of list) {
    const group = out.find(([origin]) => origin === s.origin);
    if (group) group[1].push(s);
    else out.push([s.origin, [s]]);
  }
  return out;
});
const custom = computed(() => {
  const q = query.value.trim();
  return q && !props.skills.some((s) => s.name === q) ? q : '';
});
</script>

<template>
  <Modal :title="title" wide @close="emit('close')">
    <input ref="search" v-model="query" class="input" placeholder="Search skills by name or description" @keydown.enter="custom && emit('pick', custom)" />
    <button v-if="custom" class="row custom" @click="emit('pick', custom)">
      Use <code>{{ custom }}</code> as the skill name (not installed on this machine)
    </button>
    <div class="groups">
      <section v-for="[origin, items] in groups" :key="origin">
        <h3>{{ origin }}</h3>
        <div v-for="s in items" :key="origin + s.name" class="row" role="button" tabindex="0" @click="emit('pick', s.name)" @keydown.enter="emit('pick', s.name)">
          <span class="tile">{{ (s.name.split(':').pop() || '?')[0].toUpperCase() }}</span>
          <span class="meta">
            <code class="name">{{ s.name }}</code>
            <span class="desc">{{ s.description || 'No description' }}</span>
          </span>
          <button class="btn ghost icon sm" title="Read the skill" @click.stop="emit('read', s.name)"><BookOpen :size="16" /></button>
          <button class="btn ghost icon sm fav" :class="{ on: favorites.has(s.name) }" :title="favorites.has(s.name) ? 'Remove from favorites' : 'Add to favorites'" @click.stop="toggleFavorite(s.name)">
            <Star :size="16" />
          </button>
        </div>
      </section>
      <p v-if="!groups.length && !custom" class="muted">No skill matches.</p>
    </div>
  </Modal>
</template>

<style scoped>
.groups { margin-top: 12px; max-height: 60vh; overflow: auto; }
h3 { position: sticky; top: 0; background: var(--surface); padding: 10px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px; background: none; text-align: left; cursor: pointer; }
.row:hover { background: var(--hover); }
.row.custom { margin-top: 8px; border: 1px dashed var(--border-strong); }
.tile { display: grid; place-items: center; width: 32px; height: 32px; flex: none; border: 1px solid var(--border); border-radius: 6px; font-weight: 700; color: var(--brand); background: var(--surface); }
.meta { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.name { font-weight: 600; }
.desc { color: var(--muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fav.on { color: #e5a00d; }
.fav.on :deep(svg) { fill: currentColor; }
</style>
