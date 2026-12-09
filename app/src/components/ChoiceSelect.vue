<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Check, ChevronDown } from 'lucide-vue-next';

export interface Choice { value: string; label: string; description?: string }
const props = defineProps<{ modelValue: string; choices: Choice[]; name: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const current = computed(() => props.choices.find((c) => c.value === props.modelValue) ?? props.choices[0]);
function pick(value: string) {
  emit('update:modelValue', value);
  open.value = false;
}
const outside = (e: MouseEvent) => root.value && !root.value.contains(e.target as Node) && (open.value = false);
onMounted(() => document.addEventListener('mousedown', outside));
onUnmounted(() => document.removeEventListener('mousedown', outside));
</script>

<template>
  <div ref="root" class="choice-select">
    <button type="button" class="trigger" :class="{ open }" :aria-label="name" :aria-expanded="open" @click="open = !open" @keydown.escape="open = false">
      <span class="text">
        <strong>{{ current?.label }}</strong>
        <span v-if="current?.description">{{ current.description }}</span>
      </span>
      <ChevronDown :size="16" />
    </button>
    <div v-if="open" class="menu" role="listbox">
      <button v-for="c in choices" :key="c.value" type="button" role="option" :aria-selected="c.value === modelValue" class="item" :class="{ on: c.value === modelValue }" @click="pick(c.value)">
        <span class="text"><strong>{{ c.label }}</strong><span v-if="c.description">{{ c.description }}</span></span>
        <Check v-if="c.value === modelValue" :size="16" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.choice-select { position: relative; }
.trigger { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 48px; padding: 6px 10px 6px 12px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); cursor: pointer; text-align: left; }
.trigger:hover, .trigger.open { border-color: var(--primary); }
.trigger > svg { color: var(--muted); flex: none; }
.text { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.text strong { font-size: 13.5px; font-weight: 600; }
.text span { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu { position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; right: 0; min-width: 220px; max-height: 320px; overflow: auto; padding: 4px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-lg); }
.item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px; background: none; cursor: pointer; text-align: left; }
.item:hover { background: var(--hover); }
.item.on { background: var(--primary-soft); }
.item.on > svg { color: var(--primary); }
.item .text span { white-space: normal; }
</style>
