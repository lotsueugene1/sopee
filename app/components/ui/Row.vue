<script setup lang="ts">
import type { Component } from 'vue'

/** The `hint` slot replaces `hint` where it needs links; `lead` comes before the icon (a drag handle). `as="li"` for a card that is a list (`<UiCard as="ol">`). */
const { as = 'div', icon, label, hint, iconClass = 'text-ink-4' } = defineProps<{
  as?: string
  /** A Lucide icon */
  icon: Component
  label: string
  hint?: string
  iconClass?: string
}>()
</script>

<template>
  <component :is="as" class="sp-card-row flex items-center gap-2.5">
    <slot name="lead" />
    <component :is="icon" class="size-4 shrink-0" :class="iconClass" aria-hidden="true" />
    <span class="mr-auto text-[13px] font-medium text-ink-1">{{ label }}<span v-if="hint || $slots.hint" class="block text-[12px]/[18px] font-normal text-ink-4"><slot name="hint">{{ hint }}</slot></span></span>
    <slot />
  </component>
</template>
