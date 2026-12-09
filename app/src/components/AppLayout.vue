<script setup lang="ts">
import { computed } from 'vue';
import { Brain, FolderGit2, Moon, Play, Plug, Plus, Puzzle, Settings2, Sun, Workflow } from 'lucide-vue-next';
import { useAppState } from '../lib/state';
import { useTheme } from '../lib/theme';

const { state } = useAppState();
const { theme, toggle } = useTheme();
const project = computed(() => state.value?.root.split('/').pop() ?? '');
const parent = computed(() => state.value?.root.split('/').slice(-3, -1).join('/') ?? '');
const groups = [
  { label: 'Build', items: [
    { to: '/workflows', label: 'Workflows', icon: Workflow },
    { to: '/skills', label: 'Skills', icon: Puzzle },
  ] },
  { label: 'Follow', items: [{ to: '/runs', label: 'Runs', icon: Play }, { to: '/learning', label: 'Learning', icon: Brain }] },
  { label: 'Project', items: [
    { to: '/connections', label: 'Connections', icon: Plug },
    { to: '/settings', label: 'Settings', icon: Settings2 },
  ] },
];
</script>

<template>
  <div class="layout">
    <aside class="side">
      <RouterLink to="/workflows" class="logo">forge</RouterLink>
      <div class="project" :title="state?.root">
        <span class="tile"><FolderGit2 :size="16" /></span>
        <div class="name">
          <strong>{{ project }}</strong>
          <code>…/{{ parent }}</code>
        </div>
      </div>
      <RouterLink to="/workflows/new" class="btn brand create"><Plus :size="17" />New workflow</RouterLink>
      <nav>
        <div v-for="g in groups" :key="g.label" class="group">
          <span class="label">{{ g.label }}</span>
          <RouterLink v-for="item in g.items" :key="item.to" :to="item.to" class="item">
            <component :is="item.icon" :size="17" />{{ item.label }}
          </RouterLink>
        </div>
      </nav>
      <button class="item theme" @click="toggle">
        <Moon v-if="theme === 'light'" :size="17" /><Sun v-else :size="17" />{{ theme === 'light' ? 'Dark mode' : 'Light mode' }}
      </button>
    </aside>
    <main class="main"><div class="page"><slot /></div></main>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: 244px 1fr; height: 100vh; overflow: hidden; }
.side { display: flex; flex-direction: column; gap: 14px; padding: 18px 12px 12px; border-right: 1px solid var(--border); background: var(--surface-2); overflow-y: auto; }
.logo { padding: 0 10px; font-size: 21px; font-weight: 800; letter-spacing: -.03em; }
.project { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); min-width: 0; }
.tile { display: grid; place-items: center; flex: 0 0 28px; height: 28px; border-radius: 6px; background: var(--primary-soft); color: var(--primary); }
.name { display: flex; flex-direction: column; min-width: 0; }
.name strong { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name code { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.create { width: 100%; height: 38px; font-weight: 600; }
nav { display: flex; flex-direction: column; gap: 14px; }
.group { display: flex; flex-direction: column; gap: 1px; }
.label { padding: 0 10px 4px; font-size: 11.5px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.item { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border: 0; border-radius: 6px; background: none; font-weight: 500; cursor: pointer; text-align: left; color: var(--text); }
.item :deep(svg) { color: var(--muted); }
.item:hover { background: var(--hover); }
.item.router-link-active { background: var(--surface); box-shadow: var(--shadow); font-weight: 600; }
.item.router-link-active :deep(svg) { color: var(--brand); }
.theme { margin-top: auto; }
.main { min-width: 0; overflow-y: auto; }
.page { max-width: 1240px; margin: 0 auto; padding: 28px 40px 48px; }
</style>
