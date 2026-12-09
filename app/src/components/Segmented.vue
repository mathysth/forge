<script setup lang="ts" generic="T extends string">
defineProps<{ modelValue: T; options: { value: T; label: string }[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();
</script>

<template>
  <div class="seg" role="radiogroup">
    <button v-for="o in options" :key="o.value" type="button" role="radio" :aria-checked="modelValue === o.value"
      :class="{ on: modelValue === o.value }" @click="emit('update:modelValue', o.value)">{{ o.label }}</button>
  </div>
</template>
