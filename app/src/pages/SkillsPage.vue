<script setup lang="ts">
import { computed, ref } from 'vue';
import { Anvil, Blocks, Search, Star, User, Workflow } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import SkillReader from '../components/SkillReader.vue';
import { favorites, toggleFavorite } from '../lib/favorites';
import { useAppState } from '../lib/state';
import type { Skill } from '../lib/types';

const { state } = useAppState();
const query = ref('');
const filter = ref('all');
const reading = ref<string | null>(null);

const skills = computed(() => state.value?.skills ?? []);
const kindOf = (s: Skill) => (s.origin === 'forge' ? 'forge' : s.origin.startsWith('plugin') ? 'plugin' : 'yours');
const KIND = {
  forge: { label: 'forge', icon: Anvil, color: 'var(--brand)', soft: '#fff0e8' },
  yours: { label: 'Your skills', icon: User, color: 'var(--primary)', soft: 'var(--primary-soft)' },
  plugin: { label: 'Plugins', icon: Blocks, color: '#0e7c86', soft: '#e3f4f5' },
};

const usage = computed(() => {
  const count = new Map<string, number>();
  for (const w of state.value?.workflows ?? []) {
    for (const name of new Set(w.workflow.steps.map((s) => s.skill))) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return count;
});

const filters = computed(() => {
  const plugins = [...new Set(skills.value.filter((s) => kindOf(s) === 'plugin').map((s) => s.origin))];
  return [
    { id: 'all', label: 'All skills', n: skills.value.length },
    { id: 'fav', label: 'Favorites', n: skills.value.filter((s) => favorites.value.has(s.name)).length },
    { id: 'used', label: 'In a workflow', n: skills.value.filter((s) => usage.value.has(s.name)).length },
    { id: 'forge', label: 'forge', n: skills.value.filter((s) => kindOf(s) === 'forge').length },
    { id: 'yours', label: 'Your skills', n: skills.value.filter((s) => kindOf(s) === 'yours').length },
    ...plugins.map((p) => ({ id: p, label: p.replace(/^plugin /, ''), n: skills.value.filter((s) => s.origin === p).length, plugin: true })),
  ];
});

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return skills.value.filter((s) => {
    if (q && !s.name.toLowerCase().includes(q) && !s.description.toLowerCase().includes(q)) return false;
    if (filter.value === 'all') return true;
    if (filter.value === 'fav') return favorites.value.has(s.name);
    if (filter.value === 'used') return usage.value.has(s.name);
    if (filter.value === 'forge' || filter.value === 'yours') return kindOf(s) === filter.value;
    return s.origin === filter.value;
  });
});

const short = (name: string) => name.split(':').pop()!;
const prefix = (name: string) => (name.includes(':') ? name.slice(0, name.lastIndexOf(':') + 1) : '');
</script>

<template>
  <AppLayout>
    <div class="head">
      <div>
        <h1>Skills</h1>
        <p class="muted">Every skill a workflow step can run: forge's, the ones in your <code>~/.claude/skills</code>, and your plugins'.</p>
      </div>
    </div>

    <div class="skills-body">
      <nav class="filters">
        <label class="search"><Search :size="16" /><input v-model="query" placeholder="Search skills" /></label>
        <template v-for="(f, i) in filters" :key="f.id">
          <span v-if="'plugin' in f && !('plugin' in (filters[i - 1] ?? {}))" class="group">Plugins</span>
          <button class="filter" :class="{ on: filter === f.id }" @click="filter = f.id">
            <span>{{ f.label }}</span><span class="n">{{ f.n }}</span>
          </button>
        </template>
      </nav>

      <div>
        <p v-if="!shown.length" class="empty muted">No skill matches.</p>
        <div class="grid">
          <article v-for="s in shown" :key="s.name" class="card" tabindex="0" @click="reading = s.name" @keydown.enter="reading = s.name">
            <div class="top">
              <span class="icon" :style="{ color: KIND[kindOf(s)].color, background: KIND[kindOf(s)].soft }"><component :is="KIND[kindOf(s)].icon" :size="18" /></span>
              <button class="btn ghost icon sm fav" :class="{ on: favorites.has(s.name) }" :title="favorites.has(s.name) ? 'Remove from favorites' : 'Add to favorites'" @click.stop="toggleFavorite(s.name)"><Star :size="16" /></button>
            </div>
            <h3><span class="prefix">{{ prefix(s.name) }}</span>{{ short(s.name) }}</h3>
            <p class="desc">{{ s.description || 'No description.' }}</p>
            <footer>
              <span class="badge">{{ kindOf(s) === 'plugin' ? s.origin.replace(/^plugin /, '') : KIND[kindOf(s)].label }}</span>
              <span v-if="usage.get(s.name)" class="badge used"><Workflow :size="12" />{{ usage.get(s.name) }} workflow{{ usage.get(s.name)! > 1 ? 's' : '' }}</span>
            </footer>
          </article>
        </div>
      </div>
    </div>
    <SkillReader v-if="reading" :name="reading" @close="reading = null" />
  </AppLayout>
</template>

<style scoped>
.head { margin-bottom: 22px; }
h1 { font-size: 28px; font-weight: 700; margin-bottom: 4px; }
.head p { margin: 0; }
.skills-body { display: grid; grid-template-columns: 220px 1fr; gap: 28px; align-items: start; }
.filters { position: sticky; top: 0; display: flex; flex-direction: column; gap: 2px; }
.search { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 10px; margin-bottom: 10px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); color: var(--muted); }
.search input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; }
.group { padding: 12px 10px 4px; font-size: 11.5px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.filter { display: flex; justify-content: space-between; gap: 8px; padding: 7px 10px; border: 0; border-radius: 6px; background: none; cursor: pointer; text-align: left; }
.filter span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.filter:hover { background: var(--hover); }
.filter.on { background: var(--surface); box-shadow: var(--shadow); font-weight: 600; }
.n { color: var(--muted); font-size: 12.5px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
.card { display: flex; flex-direction: column; gap: 8px; padding: 16px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); box-shadow: var(--shadow); cursor: pointer; transition: border-color .12s, transform .12s; }
.card:hover, .card:focus-visible { border-color: var(--primary); transform: translateY(-1px); outline: none; }
.top { display: flex; align-items: flex-start; justify-content: space-between; }
.icon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; }
h3 { font-size: 14.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prefix { color: var(--muted); font-weight: 500; }
.desc { margin: 0; flex: 1; font-size: 13px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
footer { display: flex; flex-wrap: wrap; gap: 6px; }
.badge.used { display: inline-flex; align-items: center; gap: 4px; background: var(--ok-soft); color: var(--ok); }
.fav { color: var(--muted); }
.fav.on { color: #e5a00d; }
.fav.on :deep(svg) { fill: currentColor; }
.empty { padding: 40px 0; text-align: center; }
</style>
