<script setup lang="ts">
const { label, to, current = false, last = false } = defineProps<{ label: string; to: string; current?: boolean; last?: boolean }>()
</script>

<template>
  <NuxtLink
    :to="to"
    class="group/sub relative flex h-[30px] w-full shrink-0 items-center pr-2.5 pl-[39px] outline-offset-1 transition-colors"
    :class="current ? 'rounded-[6px] bg-surface-raised' : 'rounded-[8px] hover:bg-surface-hover'"
    :aria-current="current ? 'page' : undefined"
  >
    <!-- Tree guide: runs down from the parent's icon and turns in at each item -->
    <span class="pointer-events-none absolute -top-1 left-[18.5px] w-3 rounded-bl-[6px] border-b border-l border-line-tree" style="height: calc(50% + 4px)" aria-hidden="true" />
    <span v-if="!last" class="pointer-events-none absolute top-1/2 bottom-0 left-[18.5px] border-l border-line-tree" aria-hidden="true" />
    <span
      class="truncate text-[13px]/5 tracking-[-0.005em]"
      :class="current ? 'text-ink-1' : 'text-ink-2 transition-colors group-hover/sub:text-ink-1'"
    >{{ label }}</span>
  </NuxtLink>
</template>
