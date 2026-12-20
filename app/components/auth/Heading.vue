<script setup lang="ts">
/** The heading of a signed-out page. The `title` slot is for a title with the wordmark in it. */
defineProps<{ title?: string; description?: string }>()
</script>

<template>
  <div class="mb-7 flex flex-col items-center gap-2 text-center">
    <h1 class="text-[21px]/7 font-semibold tracking-[-0.025em] text-balance text-ink-1"><slot name="title">{{ title }}</slot></h1>
    <p v-if="description" class="text-[14px]/[21px] text-pretty text-ink-3">{{ description }}</p>
  </div>
</template>
