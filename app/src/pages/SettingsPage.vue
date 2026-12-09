<script setup lang="ts">
import { ask } from '../lib/confirm';
import { computed, ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { AppWindow, Ban, Check, FolderOpen, Globe, Pencil, Plus, ServerCog, SquareTerminal, Trash2, X } from 'lucide-vue-next';
import AppLayout from '../components/AppLayout.vue';
import FolderBrowser from '../components/FolderBrowser.vue';
import ListInput from '../components/ListInput.vue';
import PrincipleEditor from '../components/PrincipleEditor.vue';
import Toggle from '../components/Toggle.vue';
import { api } from '../lib/api';
import { useProjectConfig } from '../lib/config';
import { useAppState } from '../lib/state';
import { toast } from '../lib/toast';
import type { Principle } from '../lib/types';

const { config, defaults, dirty, errors, save } = useProjectConfig();
const { state } = useAppState();
onBeforeRouteLeave(() => !dirty.value || ask('Leave without saving?', 'Your changes on this page are not saved and will be lost.', { confirm: 'Discard changes', danger: true }));

const principles = ref<Principle[]>([]);
api.principles().then((r) => (principles.value = r.principles)).catch(() => {});
const browsing = ref(false);

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'de', label: 'Deutsch' },
];

const customPattern = computed(() => config.value?.branch.pattern !== 'tracker');
function setPattern(custom: boolean) {
  if (config.value) config.value.branch.pattern = custom ? '{id}-{slug}' : 'tracker';
}
const patternPreview = computed(() =>
  (config.value?.branch.pattern ?? '').replace(/\{id\}/g, '1234').replace(/\{slug\}/g, 'fix-login-redirect'),
);
function insertToken(token: string) {
  if (config.value) config.value.branch.pattern += token;
}

function pickWorktreeDir(path: string) {
  const root = state.value?.root ?? '';
  if (config.value) config.value.worktree.dir = path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
  browsing.value = false;
}

const RUNTIME = [
  { value: 'none', label: 'Not tested', icon: Ban, text: 'Checks stop at the code: tests, lint and review.' },
  { value: 'browser', label: 'Web app', icon: Globe, text: 'Claude opens the app in a browser and clicks through the ticket like a user.' },
  { value: 'api', label: 'HTTP API', icon: ServerCog, text: 'Claude calls the endpoints the ticket touches and checks the answers.' },
  { value: 'cli', label: 'Command line', icon: SquareTerminal, text: 'Claude runs the commands the ticket touches and checks their output.' },
];

const usesPrinciple = (name: string) => config.value?.principles.includes(name) ?? false;
function togglePrinciple(name: string) {
  if (!config.value) return;
  const list = config.value.principles;
  config.value.principles = list.includes(name) ? list.filter((p) => p !== name) : [...list, name];
}
function patternError(match: string | undefined) {
  if (!match) return null;
  try {
    new RegExp(match);
    return null;
  } catch (err) {
    return (err as Error).message.replace(/^Invalid regular expression: \/.*\/[a-z]*: /, '');
  }
}
const badPatterns = computed(() => (config.value?.checks.on_edit ?? []).some((c) => patternError(c.match)));
const samplePath = ref('');
function applies(match: string | undefined) {
  if (!match) return true;
  return !patternError(match) && new RegExp(match).test(samplePath.value.trim());
}

const editing = ref<{ principle?: Principle } | null>(null);
function onPrincipleSaved(list: Principle[], name: string) {
  const isNew = !editing.value?.principle;
  principles.value = list;
  editing.value = null;
  if (isNew && config.value && !usesPrinciple(name)) {
    togglePrinciple(name);
    toast('Turned on: save the settings to keep it on');
  }
}
function onPrincipleDeleted(list: Principle[], name: string) {
  principles.value = list;
  editing.value = null;
  if (config.value && !list.some((p) => p.name === name) && usesPrinciple(name)) togglePrinciple(name);
}

const unknownPrinciples = computed(() => (config.value?.principles ?? []).filter((n) => !principles.value.some((p) => p.name === n)));
</script>

<template>
  <AppLayout>
    <div class="head">
      <div>
        <h1>Settings</h1>
        <p class="muted">How forge works in this project. Saved in <code>.forge/config.json</code>; only what you change from the defaults is written.</p>
      </div>
      <span class="spacer" />
      <span v-if="dirty" class="badge warn">Unsaved changes</span>
      <button class="btn primary" :disabled="!dirty || badPatterns" :title="badPatterns ? 'Fix the file patterns in Checks first' : undefined" @click="save">Save</button>
    </div>
    <ul v-if="errors.length" class="errors"><li v-for="e in errors" :key="e">{{ e }}</li></ul>

    <div v-if="config" class="sections">
      <section>
        <header><h2>Language</h2><p>The language of the plans, reports and questions forge writes for you. Code always stays in English.</p></header>
        <div class="card">
          <div class="choices">
            <button v-for="l in LANGUAGES" :key="l.value" class="choice small" :class="{ on: config.project.report_language === l.value }" @click="config.project.report_language = l.value">
              {{ l.label }}<Check v-if="config.project.report_language === l.value" :size="15" />
            </button>
          </div>
        </div>
      </section>

      <section>
        <header><h2>Branches</h2><p>Where a ticket starts from, and how the branch forge creates for it is named.</p></header>
        <div class="card">
          <div class="field">
            <label for="base">Start from</label>
            <input id="base" v-model="config.branch.base" class="input mono short" placeholder="main" />
            <span class="hint">The branch new work is based on. A run can still start from another one (a release branch) when you say so.</span>
          </div>
          <div class="field">
            <span class="label">Branch name</span>
            <div class="choices two">
              <button class="choice" :class="{ on: !customPattern }" @click="setPattern(false)">
                <strong>Like the tracker</strong>
                <span>The name GitLab or GitHub suggests for the ticket, e.g. <code>1234-fix-login-redirect</code>.</span>
              </button>
              <button class="choice" :class="{ on: customPattern }" @click="setPattern(true)">
                <strong>My own pattern</strong>
                <span>Built from the ticket number and title.</span>
              </button>
            </div>
          </div>
          <div v-if="customPattern" class="field">
            <label for="pattern">Pattern</label>
            <div class="inline">
              <input id="pattern" v-model="config.branch.pattern" class="input mono" />
              <button class="btn sm" @click="insertToken('{id}')">+ ticket number</button>
              <button class="btn sm" @click="insertToken('{slug}')">+ title</button>
            </div>
            <span class="hint">Gives <code>{{ patternPreview }}</code> for ticket 1234 "Fix login redirect".</span>
          </div>
        </div>
      </section>

      <section>
        <header><h2>Separate checkout</h2><p>Work on each ticket in its own folder (a git worktree), so your current checkout stays as it is while a run works.</p></header>
        <div class="card">
          <div class="row">
            <Toggle v-model="config.worktree.enabled" label="Separate checkout" />
            <strong>One folder per ticket</strong>
          </div>
          <template v-if="config.worktree.enabled">
            <div class="field">
              <label for="wdir">Folder for these checkouts</label>
              <div class="inline">
                <input id="wdir" v-model="config.worktree.dir" class="input mono" />
                <button class="btn" @click="browsing = true"><FolderOpen :size="16" />Browse</button>
              </div>
              <span class="hint">Relative to the project. Each ticket gets a sub-folder named after it.</span>
            </div>
            <div class="field">
              <label for="wsetup">Install command</label>
              <input id="wsetup" v-model="config.worktree.setup" class="input mono" placeholder="npm ci && composer install" />
              <span class="hint">Run once in each new folder before the first step, to install dependencies.</span>
            </div>
            <div class="field">
              <span class="label">Files to copy in</span>
              <ListInput v-model="config.worktree.copy" placeholder=".env" add-label="Add a file" />
              <span class="hint">Files git does not track but the app needs, copied from your checkout.</span>
            </div>
          </template>
        </div>
      </section>

      <section>
        <header><h2>Checks</h2><p>Commands forge runs to catch mistakes. Two moments: right after Claude edits a file, and when the whole change is judged.</p></header>
        <div class="card">
          <h3>After each edit</h3>
          <p class="hint">Fast checks on the one file Claude just changed, like a linter or formatter. Their errors go straight back to Claude, which fixes them before going on.</p>
          <div v-if="config.checks.on_edit.length" class="table">
            <div class="thead three"><span>Files it applies to</span><span>Command</span><span>Time limit</span><span /></div>
            <template v-for="(c, i) in config.checks.on_edit" :key="`e${i}`">
              <div class="trow three">
                <div class="pattern">
                  <input v-model="c.match" class="input mono" :class="{ bad: patternError(c.match) }" placeholder="\.php$" aria-label="Files it applies to" :aria-invalid="!!patternError(c.match)" />
                  <span v-if="samplePath.trim() && c.match && !patternError(c.match)" class="verdict" :class="applies(c.match) ? 'yes' : 'no'" :title="applies(c.match) ? 'Runs on this file' : 'Skipped for this file'">
                    <Check v-if="applies(c.match)" :size="13" /><X v-else :size="13" />
                  </span>
                </div>
                <input v-model="c.run" class="input mono" placeholder="vendor/bin/phpstan analyse {file}" aria-label="Command" />
                <div class="unit"><input :value="c.timeout ?? ''" class="input mono" type="number" min="1" placeholder="60" aria-label="Time limit in seconds" @input="c.timeout = ($event.target as HTMLInputElement).value ? Number(($event.target as HTMLInputElement).value) : undefined" /><span>s</span></div>
                <button class="btn ghost icon sm" aria-label="Remove" @click="config.checks.on_edit.splice(i, 1)"><Trash2 :size="15" /></button>
              </div>
              <p v-if="patternError(c.match)" class="pattern-msg bad">Not a valid pattern: {{ patternError(c.match) }}</p>
              <p v-else-if="!c.match" class="pattern-msg">Empty: runs on every file Claude edits.</p>
            </template>
            <label class="try">
              <span>Try a file path</span>
              <input v-model="samplePath" class="input mono" placeholder="src/Http/Controller/UserController.php" />
              <span v-if="samplePath.trim()" class="muted">{{ config.checks.on_edit.filter((c) => applies(c.match)).length }} of {{ config.checks.on_edit.length }} checks would run</span>
            </label>
            <p class="hint legend">Files: a regular expression tested on the path from the project root, e.g. <code>\.php$</code> for PHP files, <code>\.(ts|vue)$</code> for TypeScript and Vue. Command: <code>{file}</code> is replaced by the edited file. Time limit: seconds before the check is stopped (60 if empty).</p>
          </div>
          <button class="btn sm" @click="config.checks.on_edit.push({ match: '', run: '' })"><Plus :size="15" />Add a check after each edit</button>

          <hr />
          <h3>When the change is judged</h3>
          <p class="hint">Checks on the whole project, like the tests or the type-check. The verify step runs them and fails the change if one is red.</p>
          <div v-if="config.checks.verify.length" class="table">
            <div class="thead two"><span>Name</span><span>Command</span><span /></div>
            <div v-for="(c, i) in config.checks.verify" :key="`v${i}`" class="trow two">
              <input v-model="c.name" class="input" placeholder="Tests" aria-label="Name" />
              <input v-model="c.run" class="input mono" placeholder="npm test" aria-label="Command" />
              <button class="btn ghost icon sm" aria-label="Remove" @click="config.checks.verify.splice(i, 1)"><Trash2 :size="15" /></button>
            </div>
          </div>
          <button class="btn sm" @click="config.checks.verify.push({ name: '', run: '' })"><Plus :size="15" />Add a check for the whole change</button>
        </div>
      </section>

      <section>
        <header><h2>Trying the change in the app</h2><p>Beyond reading the code, forge can use your running app to prove the ticket works, like you would by hand. This is the forge:runtime step of a workflow.</p></header>
        <div class="card">
          <div class="choices four">
            <button v-for="r in RUNTIME" :key="r.value" class="choice" :class="{ on: config.runtime.kind === r.value }" @click="config.runtime.kind = r.value">
              <component :is="r.icon" :size="18" />
              <strong>{{ r.label }}</strong>
              <span>{{ r.text }}</span>
            </button>
          </div>
          <template v-if="config.runtime.kind !== 'none'">
            <div v-if="config.runtime.kind !== 'cli'" class="field">
              <label for="url">Address of the running app</label>
              <input id="url" v-model="config.runtime.url" class="input mono" placeholder="http://localhost:4200" />
            </div>
            <div v-if="config.runtime.kind === 'browser'" class="field">
              <span class="label">Browser</span>
              <div class="choices two">
                <button class="choice" :class="{ on: config.runtime.browser === 'claude-in-chrome' }" @click="config.runtime.browser = 'claude-in-chrome'">
                  <AppWindow :size="18" /><strong>Your Chrome</strong><span>Claude in Chrome, with your sessions already logged in.</span>
                </button>
                <button class="choice" :class="{ on: config.runtime.browser === 'playwright' }" @click="config.runtime.browser = 'playwright'">
                  <Globe :size="18" /><strong>Playwright</strong><span>A separate browser that Claude drives on its own.</span>
                </button>
              </div>
            </div>
            <div class="field">
              <label for="hint">How to start it</label>
              <input id="hint" v-model="config.runtime.start_hint" class="input mono" placeholder="docker compose up -d" />
              <span class="hint">Shown when the app is not running, so you (or Claude) can start it.</span>
            </div>
            <div class="field">
              <span class="label">Addresses it may visit</span>
              <ListInput v-model="config.runtime.allowed_hosts" placeholder="localhost" add-label="Add an address" />
              <span class="hint">Claude never leaves these while testing.</span>
            </div>
          </template>
        </div>
      </section>

      <section>
        <header><h2>Design principles</h2><p>Rules of good design Claude follows while coding and that the design review checks. Add your own, or customize forge's: they are saved in <code>.forge/principles/</code>.</p></header>
        <div class="card">
          <div class="choices two">
            <div v-for="p in principles" :key="p.name" class="choice check" :class="{ on: usesPrinciple(p.name) }" role="checkbox" tabindex="0" :aria-checked="usesPrinciple(p.name)" @click="togglePrinciple(p.name)" @keydown.space.prevent="togglePrinciple(p.name)">
              <span class="box"><Check v-if="usesPrinciple(p.name)" :size="14" /></span>
              <strong>{{ p.title }} <span class="badge">{{ p.origin === 'forge' ? 'forge' : p.overrides ? 'customized' : 'this project' }}</span></strong>
              <span>{{ p.summary }}</span>
              <button class="btn ghost icon sm edit" :aria-label="p.origin === 'forge' ? 'Read or customize' : 'Edit'" :title="p.origin === 'forge' ? 'Read or customize' : 'Edit'" @click.stop="editing = { principle: p }"><Pencil :size="14" /></button>
            </div>
          </div>
          <button class="btn sm" @click="editing = {}"><Plus :size="15" />New principle</button>
          <p v-if="unknownPrinciples.length" class="hint warn">Turned on but no file found: {{ unknownPrinciples.join(', ') }}.</p>
        </div>
      </section>

      <section>
        <header><h2>Git safety</h2><p>Git commands Claude may never run in this project. The guard refuses them; you run them yourself when you want to.</p></header>
        <div class="card">
          <ListInput v-model="config.git.blocked" columns prefix="git" placeholder="push --force" add-label="Block a command" :suggestions="defaults?.git.blocked" />
          <p class="hint">Blocking <code>push</code> or <code>commit</code> also stops a workflow's ship step.</p>
        </div>
      </section>

      <section>
        <header><h2>Learning</h2><p>forge gets better with each ticket by noticing what keeps coming back.</p></header>
        <div class="card">
          <div class="row">
            <Toggle v-model="config.learn.auto" label="Learn after each run" />
            <div>
              <strong>Learn from runs automatically</strong>
              <p class="hint">At the end of a run, a fresh agent looks for what came back in 2 runs or more: a question you answer the same way, a check that fails the same way. It writes a rule in <code>.forge/rules/</code> and tells you. A lint rule, test or hook stays a proposal for you. <code>/forge:correct</code> does it by hand.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
    <FolderBrowser v-if="browsing && state" :start="state.root" title="Folder for the separate checkouts" @pick="pickWorktreeDir" @close="browsing = false" />
    <PrincipleEditor v-if="editing" :principle="editing.principle" @close="editing = null" @saved="onPrincipleSaved" @deleted="onPrincipleDeleted" />
  </AppLayout>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 24px; }
.head .badge { align-self: center; }
.head .btn { align-self: center; }
h1 { font-size: 28px; font-weight: 700; margin-bottom: 4px; }
.head p { margin: 0; }
.errors { margin: 0 0 16px; padding: 10px 14px 10px 30px; border-radius: 6px; background: var(--danger-soft); color: var(--danger); }
.sections { display: flex; flex-direction: column; }
section { display: grid; grid-template-columns: 280px 1fr; gap: 32px; padding: 24px 0; border-top: 1px solid var(--border); }
section header h2 { font-size: 15px; font-weight: 700; margin-bottom: 6px; }
section header p { margin: 0; color: var(--muted); font-size: 13px; }
.card { padding: 18px 20px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); box-shadow: var(--shadow); min-width: 0; }
.card > .field:last-child { margin-bottom: 0; }
h3 { font-size: 14px; font-weight: 700; margin-bottom: 2px; }
hr { border: 0; border-top: 1px solid var(--border); margin: 20px 0 16px; }
.short { max-width: 260px; }
.inline { display: flex; gap: 8px; align-items: center; }
.inline .input { flex: 1; }
.row { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.row:last-child { margin-bottom: 0; }
.row p { margin: 4px 0 0; }
.choices { display: grid; gap: 10px; margin-bottom: 16px; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
.choices.two { grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
.choices.four { grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); }
.card > .choices:last-child { margin-bottom: 0; }
.choice { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px 14px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); cursor: pointer; text-align: left; }
.choice span { font-size: 12.5px; color: var(--muted); }
.choice:hover { border-color: var(--primary); }
.choice.on { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); background: var(--primary-soft); }
.choice.on > svg { color: var(--primary); }
.choice.small { flex-direction: row; justify-content: space-between; align-items: center; font-weight: 500; }
.choice.check { padding-left: 42px; }
.choice .box { position: absolute; left: 14px; top: 14px; display: grid; place-items: center; width: 18px; height: 18px; border: 1px solid var(--border-strong); border-radius: 4px; background: var(--surface); color: #fff; }
.choice.on .box { background: var(--primary); border-color: var(--primary); }
.choice .badge { margin-left: 6px; }
.choice.check strong { padding-right: 28px; }
.choice .edit { position: absolute; top: 8px; right: 8px; opacity: 0; }
.choice:hover .edit, .choice:focus-within .edit { opacity: 1; }
.choice:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.table { margin: 12px 0; }
.thead, .trow { display: grid; gap: 8px; align-items: center; }
.three { grid-template-columns: 180px 1fr 90px 28px; }
.two { grid-template-columns: 180px 1fr 28px; }
.thead { padding: 0 2px 6px; font-size: 12px; font-weight: 600; color: var(--muted); }
.trow { margin-bottom: 6px; }
.unit { display: flex; align-items: center; gap: 4px; }
.unit .input { width: 100%; }
.unit span { color: var(--muted); }
.legend { margin: 8px 0 0; }
.pattern { position: relative; }
.pattern .input { width: 100%; }
.pattern:has(.verdict) .input { padding-right: 30px; }
.verdict { position: absolute; right: 7px; top: 50%; transform: translateY(-50%); display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; }
.verdict.yes { background: var(--ok-soft); color: var(--ok); }
.verdict.no { background: var(--surface-2); color: var(--muted); }
.pattern-msg { margin: -2px 0 8px; font-size: 12px; color: var(--muted); }
.pattern-msg.bad { color: var(--danger); }
.try { display: grid; grid-template-columns: 180px 1fr auto; gap: 8px; align-items: center; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--border); font-size: 12.5px; }
.try > span:first-child { font-weight: 600; color: var(--muted); }
.warn { color: var(--warn); }
</style>
