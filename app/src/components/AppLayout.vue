<script setup lang="ts">
import { computed } from 'vue';
import { Link, Moon, Play, Plus, Puzzle, Settings2, Sun, Workflow } from 'lucide-vue-next';
import { useAppState } from '../lib/state';
import { useTheme } from '../lib/theme';

defineEmits<{ create: [] }>();
const { state } = useAppState();
const { theme, toggle } = useTheme();
const project = computed(() => state.value?.root.split('/').pop() ?? '');
const nav = [
  { to: '/workflows', label: 'Workflows', icon: Workflow },
  { to: '/runs', label: 'Runs', icon: Play },
  { to: '/skills', label: 'Skills', icon: Puzzle },
  { to: '/connections', label: 'Connections', icon: Link },
  { to: '/settings', label: 'Settings', icon: Settings2 },
];
</script>

<template>
  <div class="layout">
    <header class="top">
      <RouterLink to="/workflows" class="logo"><span class="dash">_</span>forge</RouterLink>
      <span class="spacer" />
      <button class="btn ghost icon" :title="theme === 'light' ? 'Dark mode' : 'Light mode'" @click="toggle">
        <Moon v-if="theme === 'light'" :size="18" /><Sun v-else :size="18" />
      </button>
    </header>
    <aside class="side">
      <RouterLink to="/workflows/new" class="btn brand create"><Plus :size="18" />Create</RouterLink>
      <nav>
        <RouterLink v-for="item in nav" :key="item.to" :to="item.to" class="item">
          <component :is="item.icon" :size="18" />{{ item.label }}
        </RouterLink>
      </nav>
      <div class="project" :title="state?.root">
        <span class="hint">Project</span>
        <strong>{{ project }}</strong>
        <code class="muted">{{ state?.root }}</code>
      </div>
    </aside>
    <main class="main"><slot /></main>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: 232px 1fr; grid-template-rows: 56px 1fr; min-height: 100vh; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding: 0 20px; border-bottom: 1px solid var(--border); background: var(--surface); }
.logo { font-size: 22px; font-weight: 800; letter-spacing: -.02em; }
.dash { color: var(--brand); }
.side { display: flex; flex-direction: column; gap: 14px; padding: 16px 12px; border-right: 1px solid var(--border); background: var(--bg); }
.create { width: 100%; height: 40px; border-radius: 6px; font-weight: 600; }
nav { display: flex; flex-direction: column; gap: 2px; }
.item { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 6px; font-weight: 500; }
.item:hover { background: var(--hover); }
.item.router-link-active { background: var(--hover); color: var(--text); font-weight: 600; }
.item.router-link-active :deep(svg) { color: var(--brand); }
.project { margin-top: auto; display: flex; flex-direction: column; gap: 2px; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); min-width: 0; }
.project code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; }
.main { min-width: 0; padding: 28px 36px; }
</style>
