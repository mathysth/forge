<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { Plus, X } from 'lucide-vue-next';

const props = defineProps<{ modelValue: string[]; columns?: boolean; placeholder?: string; prefix?: string; addLabel?: string; suggestions?: string[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();
const list = ref<HTMLElement | null>(null);

const update = (i: number, v: string) => emit('update:modelValue', props.modelValue.map((x, j) => (j === i ? v : x)));
const remove = (i: number) => emit('update:modelValue', props.modelValue.filter((_, j) => j !== i));
async function add(value = '') {
  emit('update:modelValue', [...props.modelValue, value]);
  if (value) return;
  await nextTick();
  list.value?.querySelector<HTMLInputElement>('.rows .row:last-child input')?.focus();
}
const missing = () => (props.suggestions ?? []).filter((s) => !props.modelValue.includes(s));
</script>

<template>
  <div ref="list" class="list-input">
    <div class="rows" :class="{ columns }">
    <div v-for="(v, i) in modelValue" :key="i" class="row">
      <span v-if="prefix" class="prefix mono">{{ prefix }}</span>
      <input class="input mono" :value="v" :placeholder="placeholder" @input="update(i, ($event.target as HTMLInputElement).value)" @keydown.enter.prevent="add()" />
      <button class="btn ghost icon sm" type="button" aria-label="Remove" @click="remove(i)"><X :size="15" /></button>
    </div>
    </div>
    <div class="foot">
      <button class="btn ghost sm" type="button" @click="add()"><Plus :size="15" />{{ addLabel || 'Add' }}</button>
      <button v-for="s in missing()" :key="s" class="chip mono" type="button" :title="`Add ${s}`" @click="add(s)"><Plus :size="12" />{{ s }}</button>
    </div>
  </div>
</template>

<style scoped>
.list-input, .rows { display: flex; flex-direction: column; gap: 6px; }
.rows.columns { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px 14px; }
.row { display: flex; align-items: center; gap: 6px; }
.row .input { flex: 1; }
.prefix { color: var(--muted); padding: 0 2px 0 4px; }
.foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 3px; height: 24px; padding: 0 8px; border: 1px dashed var(--border-strong); border-radius: 12px; background: none; cursor: pointer; color: var(--muted); }
.chip:hover { color: var(--text); border-style: solid; }
</style>
