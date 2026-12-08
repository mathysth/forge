<script setup lang="ts">
import { computed, ref } from 'vue';
import { BookOpen, Search, Star } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import SkillReader from '../components/SkillReader.vue';
import { favorites, toggleFavorite } from '../lib/favorites';
import { useAppState } from '../lib/state';
import type { Skill } from '../lib/types';

const { state } = useAppState();
const query = ref('');
const reading = ref<string | null>(null);

const groups = computed(() => {
  const q = query.value.trim().toLowerCase();
  const byOrigin = new Map<string, Skill[]>();
  for (const skill of state.value?.skills ?? []) {
    if (q && !skill.name.toLowerCase().includes(q) && !skill.description.toLowerCase().includes(q)) continue;
    byOrigin.set(skill.origin, [...(byOrigin.get(skill.origin) ?? []), skill]);
  }
  return [...byOrigin.entries()];
});
</script>

<template>
  <AppLayout>
    <div class="head"><h1>Skills</h1></div>
    <p class="muted intro">Every skill a workflow step can run: forge's, yours, and your plugins'.</p>
    <label class="search"><Search :size="16" /><input v-model="query" placeholder="Search skills" /></label>
    <section v-for="[origin, skills] in groups" :key="origin">
      <h2>{{ origin }} <span class="muted">{{ skills.length }}</span></h2>
      <div class="grid">
        <div v-for="skill in skills" :key="skill.name" class="card">
          <div class="top">
            <code class="name">{{ skill.name }}</code>
            <button class="btn ghost icon sm fav" :class="{ on: favorites.has(skill.name) }" title="Favorite" @click="toggleFavorite(skill.name)"><Star :size="16" /></button>
          </div>
          <p class="muted desc">{{ skill.description || 'No description' }}</p>
          <button class="btn sm" @click="reading = skill.name"><BookOpen :size="15" />Read</button>
        </div>
      </div>
    </section>
    <SkillReader v-if="reading" :name="reading" @close="reading = null" />
  </AppLayout>
</template>

<style scoped>
.head { margin-bottom: 6px; }
h1 { font-size: 28px; font-weight: 700; }
.intro { margin: 0 0 18px; }
.search { display: flex; align-items: center; gap: 8px; width: 320px; height: 36px; padding: 0 10px; margin-bottom: 8px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); color: var(--muted); }
.search input { flex: 1; border: 0; outline: 0; background: none; }
h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; margin: 22px 0 10px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.card { display: flex; flex-direction: column; gap: 8px; padding: 14px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.desc { margin: 0; font-size: 13px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; flex: 1; }
.card .btn { align-self: flex-start; }
.fav.on { color: #e5a00d; }
.fav.on :deep(svg) { fill: currentColor; }
</style>
