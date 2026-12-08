<script setup lang="ts">
import { onBeforeRouteLeave } from 'vue-router';
import { Plus, Trash2 } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import Segmented from '../components/Segmented.vue';
import Toggle from '../components/Toggle.vue';
import { useProjectConfig } from '../lib/config';

const { config, options, dirty, errors, touch, save } = useProjectConfig();
onBeforeRouteLeave(() => !dirty.value || confirm('Discard the unsaved changes?'));

const lines = (list: string[] | undefined) => (list ?? []).join('\n');
const toLines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const value = (e: Event) => (e.target as HTMLInputElement).value;
const KIND_LABEL: Record<string, string> = { none: 'None', browser: 'Web app', api: 'HTTP API', cli: 'CLI' };
</script>

<template>
  <AppLayout>
    <div class="head">
      <h1>Settings</h1>
      <span class="spacer" />
      <button class="btn primary" :disabled="!dirty" @click="save">Save</button>
    </div>
    <p class="muted intro">The project's .forge/config.json. Only what differs from forge's defaults is written.</p>
    <ul v-if="errors.length" class="errors"><li v-for="e in errors" :key="e">{{ e }}</li></ul>

    <div v-if="config" class="list" @input="touch" @change="touch">
      <section class="card">
        <h2>Project</h2>
        <div class="grid">
          <div class="field">
            <label for="lang">Report language</label>
            <input id="lang" v-model="config.project.report_language" class="input mono" placeholder="en" />
            <span class="hint">Language of plans, reports and questions. Code stays in English.</span>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>Branches</h2>
        <div class="grid">
          <div class="field">
            <label for="base">Base branch</label>
            <input id="base" v-model="config.branch.base" class="input mono" placeholder="main" />
          </div>
          <div class="field">
            <label for="pattern">Branch name</label>
            <input id="pattern" v-model="config.branch.pattern" class="input mono" placeholder="tracker" />
            <span class="hint">"tracker" follows the tracker's convention, or a pattern like {id}-{slug}.</span>
          </div>
        </div>
        <div class="row">
          <Toggle :model-value="config.worktree.enabled" label="Worktree" @update:model-value="(v) => { config!.worktree.enabled = v; touch(); }" />
          <div>
            <strong>Run each ticket in its own worktree</strong>
            <p class="hint">Your working copy stays untouched while a run works.</p>
          </div>
        </div>
        <div v-if="config.worktree.enabled" class="grid">
          <div class="field">
            <label for="wdir">Worktrees folder</label>
            <input id="wdir" v-model="config.worktree.dir" class="input mono" />
          </div>
          <div class="field">
            <label for="wsetup">Setup command</label>
            <input id="wsetup" v-model="config.worktree.setup" class="input mono" placeholder="npm ci" />
          </div>
          <div class="field">
            <label for="wcopy">Files to copy in</label>
            <textarea id="wcopy" class="input mono" rows="3" :value="lines(config.worktree.copy)" placeholder=".env" @change="config.worktree.copy = toLines(value($event))" />
            <span class="hint">One per line, e.g. untracked .env files.</span>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>Checks</h2>
        <p class="hint">After each edit, forge runs the matching commands and shows their errors to the agent.</p>
        <div v-for="(c, i) in config.checks.on_edit" :key="`e${i}`" class="check">
          <input v-model="c.match" class="input mono" placeholder="\.php$" aria-label="Files matching" />
          <input v-model="c.run" class="input mono wide" placeholder="vendor/bin/phpstan analyse {file}" aria-label="Command" />
          <input :value="c.timeout ?? ''" class="input mono num" type="number" min="1" placeholder="60" aria-label="Timeout in seconds" @input="c.timeout = value($event) ? Number(value($event)) : undefined" />
          <button class="btn ghost icon" aria-label="Remove" @click="config.checks.on_edit.splice(i, 1); touch()"><Trash2 :size="16" /></button>
        </div>
        <button class="btn ghost sm" @click="config.checks.on_edit.push({ match: '', run: '' }); touch()"><Plus :size="15" />Add an on-edit check</button>
        <p class="hint sub">Evaluators run these to prove the change (tests, type-check, lint).</p>
        <div v-for="(c, i) in config.checks.verify" :key="`v${i}`" class="check">
          <input v-model="c.name" class="input" placeholder="Tests" aria-label="Name" />
          <input v-model="c.run" class="input mono wide" placeholder="npm test" aria-label="Command" />
          <button class="btn ghost icon" aria-label="Remove" @click="config.checks.verify.splice(i, 1); touch()"><Trash2 :size="16" /></button>
        </div>
        <button class="btn ghost sm" @click="config.checks.verify.push({ name: '', run: '' }); touch()"><Plus :size="15" />Add a verify check</button>
      </section>

      <section class="card">
        <h2>Running app</h2>
        <div class="field">
          <span class="label">What forge:runtime drives</span>
          <Segmented :model-value="config.runtime.kind" :options="options.runtime.map((k) => ({ value: k, label: KIND_LABEL[k] ?? k }))"
            @update:model-value="(v) => { config!.runtime.kind = v; touch(); }" />
        </div>
        <div v-if="config.runtime.kind !== 'none'" class="grid">
          <div v-if="config.runtime.kind !== 'cli'" class="field">
            <label for="url">URL</label>
            <input id="url" v-model="config.runtime.url" class="input mono" placeholder="http://localhost:4200" />
          </div>
          <div v-if="config.runtime.kind === 'browser'" class="field">
            <label for="browser">Browser</label>
            <select id="browser" v-model="config.runtime.browser" class="input">
              <option value="claude-in-chrome">Claude in Chrome</option>
              <option value="playwright">Playwright</option>
            </select>
          </div>
          <div class="field">
            <label for="hint">How to start it</label>
            <input id="hint" v-model="config.runtime.start_hint" class="input mono" placeholder="docker compose up -d" />
          </div>
          <div class="field">
            <label for="hosts">Allowed hosts</label>
            <textarea id="hosts" class="input mono" rows="3" :value="lines(config.runtime.allowed_hosts)" @change="config.runtime.allowed_hosts = toLines(value($event))" />
            <span class="hint">One per line. The runtime evaluator never leaves them.</span>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>Learning</h2>
        <div class="row">
          <Toggle :model-value="config.learn.auto" label="Learn after each run" @update:model-value="(v) => { config!.learn.auto = v; touch(); }" />
          <div>
            <strong>Learn from runs automatically</strong>
            <p class="hint">At the end of a run, a fresh agent looks for what came back in 2 runs or more: a question you answer the same way, a check that fails the same way. It writes a rule in .forge/rules/ and tells you; a lint rule, test or hook stays a proposal. You can still run /forge:correct by hand.</p>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>Guards</h2>
        <div class="grid">
          <div class="field">
            <label for="principles">Design principles</label>
            <textarea id="principles" class="input mono" rows="3" :value="lines(config.principles)" @change="config.principles = toLines(value($event))" />
            <span class="hint">Checked by forge:design. "solid", or a file name in .forge/principles/.</span>
          </div>
          <div class="field">
            <label for="blocked">Blocked git commands</label>
            <textarea id="blocked" class="input mono" rows="6" :value="lines(config.git.blocked)" @change="config.git.blocked = toLines(value($event))" />
            <span class="hint">One per line, without "git". The guard hook refuses them during a run.</span>
          </div>
        </div>
      </section>
    </div>
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: center; margin-bottom: 6px; }
h1 { font-size: 28px; font-weight: 700; }
h2 { font-size: 16px; font-weight: 700; margin: 0 0 12px; }
.intro { margin: 0 0 18px; }
.errors { margin: 0 0 16px; padding: 10px 14px 10px 30px; border-radius: 6px; background: var(--danger-soft); color: var(--danger); }
.list { display: flex; flex-direction: column; gap: 14px; max-width: 900px; }
.card { padding: 18px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0 16px; }
.row { display: flex; align-items: flex-start; gap: 12px; margin: 4px 0 14px; }
.row p { margin: 2px 0 0; }
.check { display: flex; gap: 8px; margin-bottom: 8px; }
.check .input { flex: 1; }
.check .wide { flex: 2.5; }
.check .num { flex: 0 0 80px; }
.sub { margin-top: 16px; }
textarea.input { resize: vertical; }
</style>
