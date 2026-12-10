<script setup lang="ts">
import type { Component } from 'vue'

export interface Figure {
  label: string
  value: string | number
  suffix?: string
  note: string
  /** Tailwind background class for a status dot beside the note */
  dot?: string
  /** Phosphor icon, drawn filled */
  icon: Component
  to?: string
}

/** A row of headline numbers, each cell divided by a hairline: sits inside a tray. */
const { figures } = defineProps<{ figures: Figure[] }>()
</script>

<template>
  <dl class="grid grid-cols-2 lg:grid-cols-4">
    <div
      v-for="(f, i) in figures"
      :key="f.label"
      class="relative flex min-w-0 flex-col border-line-card px-4 py-3.5 max-lg:odd:border-r-[0.5px] max-lg:[&:nth-child(-n+2)]:border-b-[0.5px]"
      :class="[i < figures.length - 1 && 'lg:border-r-[0.5px]', f.to && 'transition-colors hover:bg-surface-hover']"
    >
      <dt class="flex min-w-0 items-center gap-[7px] text-[13px]/5 tracking-[-0.005em] text-ink-2">
        <component :is="f.icon" :size="14" weight="fill" class="shrink-0 text-ink-4" aria-hidden="true" />
        <NuxtLink v-if="f.to" :to="f.to" class="truncate outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">{{ f.label }}</NuxtLink>
        <span v-else class="truncate">{{ f.label }}</span>
      </dt>
      <dd class="mt-2 flex min-w-0 items-baseline gap-[5px]">
        <span class="text-[24px]/8 tracking-[-0.02em] text-ink-1 tabular-nums">{{ f.value }}</span>
        <span v-if="f.suffix" class="truncate text-[13px]/5 tracking-[-0.005em] text-ink-4">{{ f.suffix }}</span>
      </dd>
      <dd class="mt-[22px] flex min-w-0 items-center gap-[7px] text-[12px]/4 tracking-[-0.005em] text-ink-4">
        <span v-if="f.dot" class="size-1.5 shrink-0 rounded-full" :class="f.dot" aria-hidden="true" />
        <span class="truncate">{{ f.note }}</span>
      </dd>
    </div>
  </dl>
</template>
