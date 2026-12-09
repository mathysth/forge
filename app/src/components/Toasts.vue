<script setup lang="ts">
import { CircleCheck, TriangleAlert } from 'lucide-vue-next';
import { toasts } from '../lib/toast';
</script>

<template>
  <div class="toasts" aria-live="polite">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="t.tone">
      <TriangleAlert v-if="t.tone === 'error'" :size="16" />
      <CircleCheck v-else :size="16" />
      <span>{{ t.text }}</span>
    </div>
  </div>
</template>

<style scoped>
.toasts { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); z-index: 60; display: flex; flex-direction: column; gap: 8px; }
.toast { display: flex; align-items: center; gap: 8px; max-width: 560px; padding: 10px 14px; border-radius: 6px; background: var(--bar); color: #fff; box-shadow: var(--shadow-lg); }
.toast.ok :first-child { color: #4ccb7f; }
.toast.error :first-child { color: #ff8a80; }
</style>
