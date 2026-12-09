<script setup lang="ts">
import { ChevronDown, ChevronRight, CircleCheck, TriangleAlert } from 'lucide-vue-next';

defineProps<{ title: string; open: boolean; status?: 'ok' | 'issue' | null }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <section class="section">
    <button type="button" class="head" :aria-expanded="open" @click="emit('toggle')">
      <ChevronDown v-if="open" :size="18" /><ChevronRight v-else :size="18" />
      <span class="title">{{ title }}</span>
      <TriangleAlert v-if="status === 'issue'" :size="20" class="issue" />
      <CircleCheck v-else-if="status === 'ok'" :size="20" class="ok" />
    </button>
    <div v-if="open" class="content"><slot /></div>
  </section>
</template>

<style scoped>
.section { border-bottom: 1px solid var(--border); }
.head { display: flex; align-items: center; gap: 10px; width: 100%; padding: 14px 18px; border: 0; background: none; cursor: pointer; text-align: left; }
.head:hover { background: var(--surface-2); }
.title { flex: 1; font-weight: 600; font-size: 15px; }
.ok { color: var(--surface); fill: var(--ok); }
.issue { color: var(--warn); }
.content { padding: 4px 20px 18px 46px; }
</style>
