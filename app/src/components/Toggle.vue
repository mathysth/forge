<script setup lang="ts">
defineProps<{ modelValue: boolean; disabled?: boolean; label?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>

<template>
  <button type="button" role="switch" class="toggle" :class="{ on: modelValue }" :aria-checked="modelValue" :aria-label="label"
    :disabled="disabled" @click.stop="emit('update:modelValue', !modelValue)">
    <span class="knob" />
  </button>
</template>

<style scoped>
.toggle { position: relative; width: 36px; height: 20px; flex: none; border: 0; border-radius: 999px; background: var(--border-strong); cursor: pointer; transition: background .15s; }
.toggle.on { background: var(--primary); }
.toggle:disabled { opacity: .5; cursor: not-allowed; }
.knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s; }
.toggle.on .knob { transform: translateX(16px); }
</style>
