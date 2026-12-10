<script setup lang="ts">
defineProps<{ title: string; subtitle?: string }>()
</script>

<template>
  <header class="sp-card-row flex items-center gap-[9px]">
    <div v-if="$slots.icon" class="flex shrink-0 text-ink-4 [&>svg]:size-[15px]">
      <slot name="icon" />
    </div>
    <div class="min-w-0 flex-1">
      <h2 class="truncate text-[13px]/5 font-medium tracking-[-0.005em] text-ink-1">{{ title }}</h2>
      <p v-if="subtitle" class="truncate text-[12.5px]/[18px] tracking-[-0.005em] text-ink-4">{{ subtitle }}</p>
    </div>
    <div v-if="$slots.actions" class="flex shrink-0 items-center gap-1.5">
      <slot name="actions" />
    </div>
  </header>
</template>
