<script setup lang="ts">
import { computed, ref } from 'vue';
import { Brain, Check, ChevronsUpDown, FolderGit2, FolderPlus, Moon, Play, Plug, Plus, Puzzle, Settings2, Sun, Workflow, X } from 'lucide-vue-next';
import FolderBrowser from './FolderBrowser.vue';
import { api } from '../lib/api';
import { useAppState } from '../lib/state';
import { useTheme } from '../lib/theme';
import { toast } from '../lib/toast';

const { state } = useAppState();
const { theme, toggle } = useTheme();
const project = computed(() => state.value?.root.split('/').pop() ?? '');
const parent = computed(() => state.value?.root.split('/').slice(-3, -1).join('/') ?? '');

type ProjectList = Awaited<ReturnType<typeof api.projects>>;
const menu = ref(false);
const adding = ref(false);
const projects = ref<ProjectList['projects']>([]);
const shortPath = (path: string) => `…/${path.split('/').slice(-3, -1).join('/')}`;

async function toggleMenu() {
  menu.value = !menu.value;
  if (menu.value) projects.value = (await api.projects()).projects;
}
// Every page holds data of the open project: switching reloads the app on the new one.
async function open(path: string) {
  adding.value = false;
  if (path === state.value?.root) return (menu.value = false);
  try {
    await api.openProject(path);
    window.location.assign('/workflows');
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}
async function forget(path: string) {
  projects.value = (await api.forgetProject(path)).projects;
}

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
      <div class="switcher">
        <button class="project" :title="state?.root" :aria-expanded="menu" @click="toggleMenu">
          <span class="tile"><FolderGit2 :size="16" /></span>
          <div class="name">
            <strong>{{ project }}</strong>
            <code>…/{{ parent }}</code>
          </div>
          <ChevronsUpDown :size="15" class="chev" />
        </button>
        <div v-if="menu" class="menu" @mouseleave="menu = false">
          <div v-for="p in projects" :key="p.path" class="entry" :class="{ off: !p.found }">
            <button class="pick" :disabled="!p.found" :title="p.found ? p.path : `forge is no longer installed in ${p.path}`" @click="open(p.path)">
              <Check v-if="p.path === state?.root" :size="15" class="on" /><span v-else class="gap" />
              <span class="name"><strong>{{ p.name }}</strong><code>{{ shortPath(p.path) }}</code></span>
            </button>
            <button v-if="p.saved && p.path !== state?.root" class="forget" title="Remove from the list" @click="forget(p.path)"><X :size="14" /></button>
          </div>
          <button class="pick add" @click="(menu = false), (adding = true)"><FolderPlus :size="15" />Open another project…</button>
        </div>
      </div>
      <FolderBrowser v-if="adding && state" :start="state.root" title="Open a project where forge is installed" @pick="open" @close="adding = false" />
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
.switcher { position: relative; }
.project { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); min-width: 0; text-align: left; cursor: pointer; }
.project:hover { border-color: var(--border-strong); }
.chev { margin-left: auto; flex: none; color: var(--muted); }
.menu { position: absolute; z-index: 50; top: calc(100% + 4px); left: 0; right: 0; display: flex; flex-direction: column; padding: 4px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow); }
.entry { display: flex; align-items: center; }
.entry.off { opacity: .5; }
.pick { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; padding: 6px 8px; border: 0; border-radius: 6px; background: none; text-align: left; cursor: pointer; }
.pick:hover:not(:disabled) { background: var(--hover); }
.pick:disabled { cursor: not-allowed; }
.pick .on { flex: none; color: var(--primary); }
.pick .gap { flex: 0 0 15px; }
.pick.add { margin-top: 4px; border-top: 1px solid var(--border); border-radius: 0 0 6px 6px; color: var(--muted); font-size: 13px; }
.forget { display: grid; place-items: center; flex: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
.forget:hover { background: var(--hover); color: var(--danger); }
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
