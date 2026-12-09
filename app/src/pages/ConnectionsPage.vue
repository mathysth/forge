<script setup lang="ts">
import { ask } from '../lib/confirm';
import { computed, ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { ChevronRight, CircleAlert, CircleCheck, KeyRound, Plug, Star, SquareTerminal } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import Drawer from '../components/Drawer.vue';
import { api } from '../lib/api';
import { useProjectConfig } from '../lib/config';
import type { HostInfo, TrackerConfig } from '../lib/types';

const { config, options, dirty, errors, save } = useProjectConfig();
onBeforeRouteLeave(() => !dirty.value || ask('Leave without saving?', 'Your changes on this page are not saved and will be lost.', { confirm: 'Discard changes', danger: true }));
const host = ref<HostInfo>({ env: [], cli: [], mcp: [], agents: [] });
api.host().then((h) => (host.value = h)).catch(() => {});

type Mode = 'cli' | 'api' | 'mcp';
interface Tracker {
  id: string;
  name: string;
  about: string;
  color: string;
  letter: string;
  cli?: string;
  fields: Partial<Record<Mode, (keyof TrackerConfig)[]>>;
}
const TRACKERS: Tracker[] = [
  { id: 'gitlab', name: 'GitLab', about: 'Issues and merge requests', color: '#e24329', letter: 'GL', cli: 'glab', fields: { cli: ['repo'], api: ['repo', 'base_url', 'token_env'], mcp: ['repo', 'mcp_server'] } },
  { id: 'github', name: 'GitHub', about: 'Issues and pull requests', color: '#24292f', letter: 'GH', cli: 'gh', fields: { cli: ['repo'], api: ['repo', 'token_env'], mcp: ['repo', 'mcp_server'] } },
  { id: 'linear', name: 'Linear', about: 'Issues and cycles', color: '#5e6ad2', letter: 'Li', fields: { api: ['team', 'api_key_env'], mcp: ['team', 'mcp_server'] } },
  { id: 'jira', name: 'Jira', about: 'Issues and sprints', color: '#0c66e4', letter: 'Ji', fields: { api: ['base_url', 'email_env', 'token_env'], mcp: ['base_url', 'mcp_server'] } },
  { id: 'file', name: 'Markdown files', about: 'Tickets written as .md files in the project', color: '#6b625c', letter: 'MD', fields: {} },
];

const FIELD: Record<string, { label: string; placeholder: string; hint: string }> = {
  repo: { label: 'Project', placeholder: 'group/project', hint: 'Lets you give a bare number like 123. A full ticket link always works.' },
  base_url: { label: 'Server address', placeholder: 'https://gitlab.example.com', hint: 'Only for a self-hosted server. Empty: taken from the ticket link.' },
  token_env: { label: 'Variable holding the token', placeholder: 'GITLAB_TOKEN', hint: 'The name of an environment variable in the terminal where you start Claude Code. forge never stores the token itself.' },
  api_key_env: { label: 'Variable holding the API key', placeholder: 'LINEAR_API_KEY', hint: 'The name of an environment variable in the terminal where you start Claude Code.' },
  email_env: { label: 'Variable holding your email', placeholder: 'JIRA_EMAIL', hint: 'Jira logs in with your email and an API token.' },
  team: { label: 'Team key', placeholder: 'ENG', hint: 'The prefix of your issue ids, e.g. ENG for ENG-123.' },
  mcp_server: { label: 'MCP server', placeholder: '', hint: '' },
};

const tracker = (id: string) => (config.value?.tickets[id] ?? {}) as TrackerConfig;
const modeOf = (t: Tracker): Mode => (tracker(t.id).via as Mode) || (t.cli ? 'cli' : 'api');
function set(id: string, field: keyof TrackerConfig, value: string) {
  if (config.value) config.value.tickets[id] = { ...tracker(id), [field]: value };
}
const main = computed(() => config.value?.tickets.source ?? 'file');
const makeMain = (id: string) => config.value && (config.value.tickets.source = id);

const mcpFor = (t: Tracker) => {
  const wanted = (tracker(t.id).mcp_server || '').toLowerCase();
  return host.value.mcp.filter((s) => (wanted ? s.name.toLowerCase() === wanted : s.name.toLowerCase().includes(t.id === 'jira' ? 'atlassian' : t.id) || s.name.toLowerCase().includes(t.id)));
};

// Whether forge can reach the tracker with what this machine has, in plain words.
function status(t: Tracker): { ok: boolean; text: string } {
  if (t.id === 'file') return { ok: true, text: `Reads ${tracker('file').dir || '.forge/tickets'}` };
  const c = tracker(t.id);
  const mode = modeOf(t);
  if (mode === 'cli') return host.value.cli.includes(t.cli!) ? { ok: true, text: `${t.cli} is installed` } : { ok: false, text: `${t.cli} not found on this machine` };
  if (mode === 'api') {
    const vars = (t.fields.api ?? []).filter((f) => f.endsWith('_env')).map((f) => c[f] as string).filter(Boolean);
    const missing = vars.filter((v) => !host.value.env.includes(v));
    if (!vars.length) return { ok: false, text: 'Name the variable holding the token' };
    return missing.length ? { ok: false, text: `${missing.join(', ')} not set in your terminal` } : { ok: true, text: `${vars.join(', ')} found` };
  }
  const found = mcpFor(t);
  return found.length ? { ok: true, text: `Uses the "${found[0].name}" MCP server` } : { ok: false, text: 'No matching MCP server found in Claude Code' };
}

const MODES: Record<Mode, { label: string; icon: typeof Plug; text: (t: Tracker) => string }> = {
  cli: { label: 'Command line', icon: SquareTerminal, text: (t) => `Uses ${t.cli}, the ${t.name} command line, already logged in on your machine (${t.cli} auth login). Nothing to store here.` },
  api: { label: 'API token', icon: KeyRound, text: (t) => `forge calls the ${t.name} API with a token you keep in an environment variable. You give the name of the variable, not the token.` },
  mcp: { label: 'MCP server', icon: Plug, text: (t) => `Claude reads tickets through a ${t.name} MCP server you already added to Claude Code (claude mcp add, or a claude.ai connector). forge only needs its name.` },
};

const open = ref<Tracker | null>(null);
const usedCount = computed(() => TRACKERS.filter((t) => t.id === main.value || status(t).ok).length);
</script>

<template>
  <AppLayout>
    <div class="head">
      <div>
        <h1>Connections</h1>
        <p class="muted">Where forge reads your tickets. The main tracker is used when you give a bare number like <code>/forge:run 123</code>; the others still work with a full link.</p>
      </div>
      <span class="spacer" />
      <span v-if="dirty" class="badge warn">Unsaved changes</span>
      <button class="btn primary" :disabled="!dirty" @click="save">Save</button>
    </div>
    <ul v-if="errors.length" class="errors"><li v-for="e in errors" :key="e">{{ e }}</li></ul>

    <div v-if="config" class="list">
      <div class="list-head"><span>{{ usedCount }} of {{ TRACKERS.length }} ready</span></div>
      <button v-for="t in TRACKERS" :key="t.id" class="row" @click="open = t">
        <span class="logo" :style="{ background: t.color }">{{ t.letter }}</span>
        <div class="what">
          <strong>{{ t.name }}<span v-if="main === t.id" class="badge main"><Star :size="12" />Main tracker</span></strong>
          <span class="muted">{{ t.about }}</span>
        </div>
        <span v-if="t.id !== 'file'" class="badge mode"><component :is="MODES[modeOf(t)].icon" :size="13" />{{ MODES[modeOf(t)].label }}</span>
        <span class="state" :class="status(t).ok ? 'ok' : 'todo'">
          <CircleCheck v-if="status(t).ok" :size="15" /><CircleAlert v-else :size="15" />{{ status(t).text }}
        </span>
        <ChevronRight :size="18" class="chev" />
      </button>
    </div>

    <Drawer v-if="open && config" :title="open.name" :subtitle="open.about" @close="open = null">
      <template #icon><span class="logo" :style="{ background: open.color }">{{ open.letter }}</span></template>

      <div class="main-box" :class="{ on: main === open.id }">
        <Star :size="18" />
        <div>
          <strong>{{ main === open.id ? 'This is the main tracker' : 'Not the main tracker' }}</strong>
          <p class="hint">{{ main === open.id ? 'A bare number like 123 is looked up here.' : 'Tickets from here need a full link or key.' }}</p>
        </div>
        <button v-if="main !== open.id" class="btn sm" @click="makeMain(open.id)">Make main</button>
      </div>

      <template v-if="open.id === 'file'">
        <div class="field">
          <label for="file-dir">Folder of the ticket files</label>
          <input id="file-dir" class="input mono" :value="tracker('file').dir ?? ''" placeholder=".forge/tickets" @input="set('file', 'dir', ($event.target as HTMLInputElement).value)" />
          <span class="hint">One Markdown file per ticket. <code>/forge:run login-bug</code> reads <code>login-bug.md</code> there.</span>
        </div>
      </template>

      <template v-else>
        <h3>How forge reaches {{ open.name }}</h3>
        <div class="modes">
          <button v-for="m in (options.via[open.id] ?? []) as Mode[]" :key="m" class="mode-card" :class="{ on: modeOf(open) === m }" @click="set(open.id, 'via', m)">
            <span class="radio" />
            <component :is="MODES[m].icon" :size="18" />
            <div>
              <strong>{{ MODES[m].label }}</strong>
              <p>{{ MODES[m].text(open) }}</p>
            </div>
          </button>
        </div>

        <div class="check" :class="status(open).ok ? 'ok' : 'todo'">
          <CircleCheck v-if="status(open).ok" :size="16" /><CircleAlert v-else :size="16" />
          <span>{{ status(open).text }}</span>
        </div>

        <h3>Details</h3>
        <template v-for="f in open.fields[modeOf(open)] ?? []" :key="f">
          <div v-if="f === 'mcp_server'" class="field">
            <label :for="`${open.id}-mcp`">MCP server</label>
            <select :id="`${open.id}-mcp`" class="input" :value="tracker(open.id).mcp_server ?? ''" @change="set(open.id, 'mcp_server', ($event.target as HTMLSelectElement).value)">
              <option value="">Find it by name ({{ open.id }})</option>
              <option v-for="s in host.mcp" :key="`${s.scope}-${s.name}`" :value="s.name">{{ s.name }} ({{ s.scope === 'user' ? 'all projects' : s.scope === 'project' ? 'this project, shared' : 'this project' }})</option>
            </select>
            <span class="hint">The servers configured in Claude Code on this machine. A claude.ai connector is not listed here but works too: leave it on "Find it by name".</span>
          </div>
          <div v-else class="field">
            <label :for="`${open.id}-${f}`">{{ FIELD[f].label }}</label>
            <input :id="`${open.id}-${f}`" class="input mono" :value="tracker(open.id)[f] ?? ''" :placeholder="FIELD[f].placeholder"
              @input="set(open.id, f, ($event.target as HTMLInputElement).value)" />
            <span class="hint">{{ FIELD[f].hint }}</span>
          </div>
        </template>
      </template>

      <template #footer>
        <button class="btn" @click="open = null">Close</button>
        <button class="btn primary" :disabled="!dirty" @click="save().then(() => !errors.length && (open = null))">Save</button>
      </template>
    </Drawer>
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 24px; }
.head .badge, .head .btn { align-self: center; }
h1 { font-size: 28px; font-weight: 700; margin-bottom: 4px; }
.head p { margin: 0; max-width: 720px; }
.errors { margin: 0 0 16px; padding: 10px 14px 10px 30px; border-radius: 6px; background: var(--danger-soft); color: var(--danger); }
.list { max-width: 980px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); box-shadow: var(--shadow); overflow: hidden; }
.list-head { padding: 10px 18px; font-size: 12.5px; font-weight: 600; color: var(--muted); background: var(--surface-2); border-bottom: 1px solid var(--border); }
.row { display: flex; align-items: center; gap: 14px; width: 100%; padding: 14px 18px; border: 0; border-bottom: 1px solid var(--border); background: none; cursor: pointer; text-align: left; }
.row:last-child { border-bottom: 0; }
.row:hover { background: var(--hover); }
.logo { display: grid; place-items: center; flex: 0 0 38px; height: 38px; border-radius: 8px; color: #fff; font-weight: 800; font-size: 13px; letter-spacing: -.02em; }
.what { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.what strong { display: flex; align-items: center; gap: 8px; }
.what .muted { font-size: 13px; }
.badge.main { display: inline-flex; align-items: center; gap: 4px; background: var(--primary-soft); color: var(--primary); }
.badge.mode { display: inline-flex; align-items: center; gap: 5px; }
.state { display: inline-flex; align-items: center; gap: 6px; width: 290px; font-size: 13px; }
.state.ok { color: var(--ok); }
.state.todo { color: var(--warn); }
.chev { color: var(--muted); }
.main-box { display: flex; align-items: center; gap: 12px; padding: 12px 14px; margin-bottom: 22px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2); }
.main-box > svg { color: var(--muted); }
.main-box.on { border-color: var(--primary); background: var(--primary-soft); }
.main-box.on > svg { color: var(--primary); fill: var(--primary); }
.main-box div { flex: 1; }
.main-box p { margin: 2px 0 0; }
h3 { font-size: 14px; font-weight: 700; margin: 0 0 10px; }
.modes { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.mode-card { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); cursor: pointer; text-align: left; }
.mode-card:hover { border-color: var(--primary); }
.mode-card.on { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.mode-card > svg { margin-top: 1px; color: var(--muted); flex: 0 0 auto; }
.mode-card.on > svg { color: var(--primary); }
.mode-card p { margin: 3px 0 0; font-size: 12.5px; color: var(--muted); }
.radio { flex: 0 0 16px; height: 16px; margin-top: 2px; border: 1.5px solid var(--border-strong); border-radius: 50%; }
.mode-card.on .radio { border: 5px solid var(--primary); }
.check { display: flex; align-items: center; gap: 8px; padding: 9px 12px; margin-bottom: 22px; border-radius: 6px; font-size: 13px; }
.check.ok { background: var(--ok-soft); color: var(--ok); }
.check.todo { background: var(--warn-soft); color: var(--warn); }
</style>
