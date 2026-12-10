<script setup lang="ts">
import { PhMagnifyingGlass } from '@phosphor-icons/vue'

const { placeholder, width } = defineProps<{ placeholder?: string; width?: number }>()
const model = defineModel<string>({ default: '' })
</script>

<template>
  <label
    class="flex h-8 min-w-0 cursor-text items-center gap-2 rounded-[8px] border-[0.5px] border-line-field bg-surface-well px-2.5 transition-colors focus-within:border-ring"
    :style="width ? { width: `${width}px` } : undefined"
  >
    <PhMagnifyingGlass :size="14" weight="bold" class="shrink-0 text-ink-4" aria-hidden="true" />
    <span class="sr-only">{{ placeholder ?? 'Search' }}</span>
    <input
      v-model="model"
      type="search"
      :placeholder="placeholder ?? 'Search'"
      class="h-full min-w-0 grow bg-transparent text-[13px]/5 tracking-[-0.005em] text-ink-1 outline-none placeholder:text-ink-5 [&::-webkit-search-cancel-button]:hidden"
    >
  </label>
</template>
