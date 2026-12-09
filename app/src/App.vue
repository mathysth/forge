<script setup lang="ts">
import ConfirmDialog from './components/ConfirmDialog.vue';
import Toasts from './components/Toasts.vue';
import { useAppState } from './lib/state';

const { state, error } = useAppState();
</script>

<template>
  <p v-if="error" class="error unreachable">Cannot reach the forge server: {{ error }}. Is <code>forge ui</code> still running?</p>
  <RouterView v-else-if="state" />
  <Toasts />
  <ConfirmDialog />
</template>

<style scoped>
.unreachable { padding: 32px; }
</style>
