<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="mb-6 flex flex-col items-center gap-2 text-center">
    <h1 class="text-[20px]/7 font-semibold tracking-[-0.01em] text-ink-1">{{ title }}</h1>
    <p v-if="description" class="text-[14px]/[21px] text-pretty text-ink-3">{{ description }}</p>
  </div>
</template>
