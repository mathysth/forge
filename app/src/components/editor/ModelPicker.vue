<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Check, ChevronDown, Lock, MonitorSmartphone, Sparkles } from 'lucide-vue-next';
import type { ModelProvider } from '../../lib/types';

const props = defineProps<{ modelValue: string; providers: ModelProvider[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const all = computed(() => props.providers.flatMap((p) => p.models.map((m) => ({ ...m, provider: p }))));
const current = computed(() => all.value.find((m) => m.value === props.modelValue) ?? null);
function pick(value: string) {
  emit('update:modelValue', value);
  open.value = false;
}
const outside = (e: MouseEvent) => root.value && !root.value.contains(e.target as Node) && (open.value = false);
onMounted(() => document.addEventListener('mousedown', outside));
onUnmounted(() => document.removeEventListener('mousedown', outside));
</script>

<template>
  <div ref="root" class="picker">
    <button type="button" class="trigger" :class="{ open }" aria-label="Model" :aria-expanded="open" @click="open = !open" @keydown.escape="open = false">
      <span class="logo" :class="current?.provider.id ?? 'session'">
        <MonitorSmartphone v-if="!modelValue" :size="16" /><Sparkles v-else :size="16" />
      </span>
      <span class="text">
        <strong v-if="current">{{ current.name }} {{ current.version }}<span class="by">{{ current.provider.name }}</span></strong>
        <strong v-else-if="modelValue">{{ modelValue }}</strong>
        <strong v-else>Same as my session</strong>
        <span>{{ current?.text ?? (modelValue ? 'Not in the list: Claude Code may refuse it' : 'The model Claude Code runs right now') }}</span>
      </span>
      <ChevronDown :size="16" class="chev" />
    </button>

    <div v-if="open" class="menu" role="listbox">
      <button type="button" class="item" :class="{ on: !modelValue }" @click="pick('')">
        <span class="logo session"><MonitorSmartphone :size="15" /></span>
        <span class="text"><strong>Same as my session</strong><span>The model Claude Code runs right now</span></span>
        <Check v-if="!modelValue" :size="16" class="tick" />
      </button>
      <section v-for="p in providers" :key="p.id" class="group" :class="{ off: !p.available }">
        <header>
          <span>{{ p.name }} <em>by {{ p.by }}</em></span>
          <span v-if="!p.available" class="soon"><Lock :size="12" />Not available yet</span>
        </header>
        <p v-if="!p.available && p.note" class="note">{{ p.note }}.</p>
        <button v-for="m in p.models" :key="m.value" type="button" class="item" :class="{ on: m.value === modelValue }" :disabled="!p.available" @click="pick(m.value)">
          <span class="logo" :class="p.id"><Sparkles :size="15" /></span>
          <span class="text">
            <strong>{{ m.name }} {{ m.version }}</strong>
            <span>{{ m.text }}</span>
          </span>
          <code class="id">{{ m.id }}</code>
          <Check v-if="m.value === modelValue" :size="16" class="tick" />
        </button>
      </section>
      <p class="foot">forge saves the family (opus, sonnet…): a step always gets its newest version.</p>
    </div>
  </div>
</template>

<style scoped>
.picker { position: relative; }
.trigger { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; padding: 8px 10px; border: 1px solid var(--border-strong); border-radius: 10px; background: var(--surface); cursor: pointer; text-align: left; }
.trigger:hover, .trigger.open { border-color: var(--primary); }
.trigger.open { box-shadow: 0 0 0 3px var(--primary-soft); }
.chev { color: var(--muted); flex: none; }
.logo { display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 8px; background: var(--surface-2); color: var(--muted); }
.logo.claude { background: #fbeee6; color: #c2410c; }
.logo.codex { background: var(--surface-2); color: var(--text); }
.text { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.text strong { display: flex; align-items: baseline; gap: 8px; font-size: 14px; font-weight: 650; }
.text span { font-size: 12.5px; color: var(--muted); }
.by { font-size: 11.5px; font-weight: 500; }
.menu { position: absolute; z-index: 30; top: calc(100% + 6px); left: 0; right: 0; max-height: 440px; overflow: auto; padding: 6px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow-lg); }
.group { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--border); }
.group header { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px 4px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.group header em { font-style: normal; font-weight: 500; text-transform: none; letter-spacing: 0; }
.soon { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; background: var(--surface-2); font-size: 11px; text-transform: none; letter-spacing: 0; font-weight: 600; }
.note { margin: 0; padding: 2px 10px 8px; font-size: 12.5px; color: var(--muted); }
.item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; }
.item:hover:not(:disabled) { background: var(--hover); }
.item.on { background: var(--primary-soft); }
.item:disabled { opacity: .5; cursor: not-allowed; }
.id { flex: none; font-size: 11px; color: var(--muted); }
.tick { flex: none; color: var(--primary); }
.foot { margin: 6px 0 0; padding: 8px 10px 4px; border-top: 1px solid var(--border); font-size: 12px; color: var(--muted); }
</style>
