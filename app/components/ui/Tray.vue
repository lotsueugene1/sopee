<script setup lang="ts">
import type { Component, HTMLAttributes } from 'vue'

/** A titled frame around one inset panel: the section container on most pages. */
const { as = 'section', title, meta, icon, panelClass, flat } = defineProps<{
  as?: string
  title?: string
  meta?: string
  /** Phosphor icon, drawn filled */
  icon?: Component
  panelClass?: HTMLAttributes['class']
  /** A section of a side panel: a rule under it instead of a frame */
  flat?: boolean
}>()
const headingId = useId()
</script>

<template>
  <component :is="as" class="sp-tray" :class="flat && 'sp-tray-flat'" :aria-labelledby="title ? headingId : undefined">
    <header class="flex min-h-[43px] min-w-0 flex-wrap items-center gap-x-[9px] gap-y-0.5 pt-3" :class="flat ? 'pr-3 pb-0.5 pl-4' : 'pr-[11px] pb-[11px] pl-[13px]'">
      <slot name="icon">
        <component :is="icon" v-if="icon" :size="15" weight="fill" class="shrink-0 text-ink-4" aria-hidden="true" />
      </slot>
      <h2 v-if="title || $slots.title" :id="headingId" class="min-w-0 shrink-0 truncate text-[13px]/5 font-medium tracking-[-0.005em] text-ink-1">
        <slot name="title">{{ title }}</slot>
      </h2>
      <!-- On narrow screens the meta drops to its own line under the title instead of squeezing beside it -->
      <span
        v-if="meta || $slots.meta"
        class="min-w-0 text-[13px]/5 tracking-[-0.005em] text-pretty text-ink-4 max-sm:order-last max-sm:basis-full"
        :class="(icon || $slots.icon) && 'max-sm:pl-6'"
      >
        <slot name="meta">{{ meta }}</slot>
      </span>
      <span class="grow" />
      <slot name="actions" />
    </header>
    <div class="sp-tray-panel" :class="panelClass">
      <slot />
    </div>
  </component>
</template>
