<script setup lang="ts">
const { value, label } = defineProps<{ value: number; label?: string }>()
</script>

<template>
  <div class="sp-meter" role="meter" :aria-valuenow="Math.round(value * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="label">
    <span :style="{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }" />
  </div>
</template>
