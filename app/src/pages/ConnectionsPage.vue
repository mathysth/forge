<script setup lang="ts">
import { computed } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { KeyRound, Plug, TerminalSquare } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import Segmented from '../components/Segmented.vue';
import { useProjectConfig } from '../lib/config';
import type { TrackerConfig } from '../lib/types';

const { config, options, dirty, errors, touch, save } = useProjectConfig();
onBeforeRouteLeave(() => !dirty.value || confirm('Discard the unsaved changes?'));

const TRACKERS = [
  { id: 'gitlab', name: 'GitLab', cli: 'glab', fields: ['repo', 'base_url', 'token_env'], help: { cli: 'Uses glab, logged in with glab auth login.', api: 'Reads the token from the env var below, in the shell where Claude Code runs.', mcp: 'The agent fetches the ticket with the GitLab MCP server connected in Claude Code.' } },
  { id: 'github', name: 'GitHub', cli: 'gh', fields: ['repo', 'token_env'], help: { cli: 'Uses gh, logged in with gh auth login.', api: 'Reads the token from the env var below, in the shell where Claude Code runs.', mcp: 'The agent fetches the issue with the GitHub MCP server connected in Claude Code.' } },
  { id: 'linear', name: 'Linear', cli: '', fields: ['team', 'api_key_env'], help: { api: 'Reads the API key from the env var below.', mcp: 'The agent uses the Linear MCP server or the claude.ai connector.' } },
  { id: 'jira', name: 'Jira', cli: '', fields: ['base_url', 'email_env', 'token_env'], help: { api: 'Reads the email and token from the env vars below.', mcp: 'The agent uses the Jira or Atlassian MCP server.' } },
] as const;

const LABELS: Record<string, { label: string; placeholder: string; hint?: string }> = {
  repo: { label: 'Repository', placeholder: 'group/project', hint: 'Used for bare numbers (#123). A URL always works.' },
  base_url: { label: 'Server URL', placeholder: 'https://gitlab.example.com', hint: 'Empty: taken from the ticket URL, else the public service.' },
  token_env: { label: 'Token env var', placeholder: 'GITLAB_TOKEN' },
  api_key_env: { label: 'API key env var', placeholder: 'LINEAR_API_KEY' },
  email_env: { label: 'Email env var', placeholder: 'JIRA_EMAIL' },
  team: { label: 'Team key', placeholder: 'ENG' },
};
const MODE_LABEL: Record<string, string> = { cli: 'CLI', api: 'API token', mcp: 'MCP server' };

const tracker = (id: string) => (config.value?.tickets[id] ?? {}) as TrackerConfig;
function set(id: string, field: keyof TrackerConfig, value: string) {
  if (!config.value) return;
  config.value.tickets[id] = { ...tracker(id), [field]: value };
  touch();
}
const source = computed({
  get: () => config.value?.tickets.source ?? 'file',
  set: (v: string) => {
    if (config.value) config.value.tickets.source = v;
    touch();
  },
});
</script>

<template>
  <AppLayout>
    <div class="head">
      <h1>Connections</h1>
      <span class="spacer" />
      <button class="btn primary" :disabled="!dirty" @click="save">Save</button>
    </div>
    <p class="muted intro">Where forge reads tickets. Pick the main tracker for bare numbers; the others still work with a URL or a key.</p>
    <ul v-if="errors.length" class="errors"><li v-for="e in errors" :key="e">{{ e }}</li></ul>

    <div v-if="config" class="list">
      <article v-for="t in TRACKERS" :key="t.id" class="card" :class="{ main: source === t.id }">
        <header>
          <span class="tile">{{ t.name[0] }}</span>
          <div class="title">
            <strong>{{ t.name }}</strong>
            <span class="muted">{{ MODE_LABEL[tracker(t.id).via || (t.cli ? 'cli' : 'api')] }}</span>
          </div>
          <span class="spacer" />
          <label class="radio"><input v-model="source" type="radio" :value="t.id" />Main tracker</label>
        </header>
        <div class="body">
          <div class="field">
            <span class="label">How forge reaches it</span>
            <Segmented :model-value="tracker(t.id).via || (t.cli ? 'cli' : 'api')" :options="(options.via[t.id] ?? []).map((v) => ({ value: v, label: MODE_LABEL[v] }))"
              @update:model-value="(v) => set(t.id, 'via', v)" />
            <span class="hint mode">
              <TerminalSquare v-if="(tracker(t.id).via || (t.cli ? 'cli' : 'api')) === 'cli'" :size="14" />
              <KeyRound v-else-if="(tracker(t.id).via || (t.cli ? 'cli' : 'api')) === 'api'" :size="14" />
              <Plug v-else :size="14" />
              {{ (t.help as Record<string, string>)[tracker(t.id).via || (t.cli ? 'cli' : 'api')] }}
            </span>
          </div>
          <div class="grid">
            <template v-for="f in t.fields" :key="f">
              <div v-if="!(f.endsWith('_env') && (tracker(t.id).via || (t.cli ? 'cli' : 'api')) !== 'api')" class="field">
                <label :for="`${t.id}-${f}`">{{ LABELS[f].label }}</label>
                <input :id="`${t.id}-${f}`" class="input mono" :value="tracker(t.id)[f as keyof TrackerConfig] ?? ''" :placeholder="LABELS[f].placeholder"
                  @input="set(t.id, f as keyof TrackerConfig, ($event.target as HTMLInputElement).value)" />
                <span v-if="LABELS[f].hint" class="hint">{{ LABELS[f].hint }}</span>
              </div>
            </template>
            <div v-if="tracker(t.id).via === 'mcp'" class="field">
              <label :for="`${t.id}-mcp`">MCP server name</label>
              <input :id="`${t.id}-mcp`" class="input mono" :value="tracker(t.id).mcp_server ?? ''" :placeholder="t.id" @input="set(t.id, 'mcp_server', ($event.target as HTMLInputElement).value)" />
              <span class="hint">As listed by /mcp in Claude Code. Empty: {{ t.id }}.</span>
            </div>
          </div>
        </div>
      </article>
      <article class="card" :class="{ main: source === 'file' }">
        <header>
          <span class="tile">M</span>
          <div class="title"><strong>Markdown files</strong><span class="muted">Tickets written as .md files in the project</span></div>
          <span class="spacer" />
          <label class="radio"><input v-model="source" type="radio" value="file" />Main tracker</label>
        </header>
        <div class="body">
          <div class="field">
            <label for="file-dir">Folder</label>
            <input id="file-dir" class="input mono" :value="tracker('file').dir ?? ''" placeholder=".forge/tickets" @input="set('file', 'dir', ($event.target as HTMLInputElement).value)" />
          </div>
        </div>
      </article>
      <p class="hint note">Tokens never go in this file: forge only stores the name of the env var, and reads its value from your shell when a run fetches a ticket.</p>
    </div>
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: center; margin-bottom: 6px; }
h1 { font-size: 28px; font-weight: 700; }
.intro { margin: 0 0 18px; }
.errors { margin: 0 0 16px; padding: 10px 14px 10px 30px; border-radius: 6px; background: var(--danger-soft); color: var(--danger); }
.list { display: flex; flex-direction: column; gap: 14px; max-width: 900px; }
.card { border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow); }
.card.main { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
header { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--border); }
.tile { display: grid; place-items: center; width: 36px; height: 36px; border: 1px solid var(--border); border-radius: 6px; font-weight: 800; color: var(--brand); }
.title { display: flex; flex-direction: column; }
.title .muted { font-size: 12.5px; }
.radio { display: flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
.body { padding: 16px 18px 2px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0 16px; }
.mode { display: flex; align-items: center; gap: 6px; }
.note { margin-top: 4px; }
</style>
