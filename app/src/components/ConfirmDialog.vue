<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { answer, pending } from '../lib/confirm';
</script>

<template>
  <Modal v-if="pending" :title="pending.title" @close="answer(false)">
    <div class="body">
      <span class="icon" :class="{ danger: pending.danger }"><TriangleAlert :size="20" /></span>
      <p>{{ pending.message }}</p>
    </div>
    <template #footer>
      <button class="btn" @click="answer(false)">Cancel</button>
      <button class="btn" :class="pending.danger ? 'danger-solid' : 'primary'" autofocus @click="answer(true)">{{ pending.confirm }}</button>
    </template>
  </Modal>
</template>

<style scoped>
.body { display: flex; gap: 14px; align-items: flex-start; max-width: 440px; }
.body p { margin: 0; line-height: 1.6; }
.icon { display: grid; place-items: center; flex: 0 0 40px; height: 40px; border-radius: 50%; background: var(--warn-soft); color: var(--warn); }
.icon.danger { background: var(--danger-soft); color: var(--danger); }
.danger-solid { background: var(--danger); border-color: var(--danger); color: #fff; }
.danger-solid:hover { filter: brightness(.92); }
</style>
