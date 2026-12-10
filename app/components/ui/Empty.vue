<script setup lang="ts">
defineProps<{ title: string; body?: string }>()
</script>

<template>
  <div class="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <span v-if="$slots.icon" class="flex size-10 items-center justify-center rounded-[10px] border-[0.5px] border-line-control bg-surface-raised text-ink-3 shadow-tile" aria-hidden="true">
      <slot name="icon" />
    </span>
    <h2 class="mt-4 text-[15px]/6 font-medium tracking-[-0.01em] text-ink-1">{{ title }}</h2>
    <p v-if="body" class="mt-1 max-w-sm text-[13px]/5 text-pretty text-ink-3">{{ body }}</p>
    <div v-if="$slots.default" class="mt-4"><slot /></div>
  </div>
</template>
