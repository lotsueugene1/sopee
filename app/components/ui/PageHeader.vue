<script setup lang="ts">
/**
 * The page's title and its actions. Actions always go up into the top bar, next to the breadcrumb.
 * `hidden` keeps the title for screen readers only: list pages are named by the breadcrumb.
 * Without a title it only places actions, for pages that draw their own heading.
 */
defineProps<{ title?: string; description?: string; hidden?: boolean }>()
// The root is a fragment (teleport + heading), so attributes such as `class` go to the visible header
defineOptions({ inheritAttrs: false })
</script>

<template>
  <Teleport v-if="$slots.actions" defer to="#sp-header-actions">
    <slot name="actions" />
  </Teleport>
  <h1 v-if="title && hidden" class="sr-only">{{ title }}</h1>
  <header v-else-if="title" v-bind="$attrs" class="flex min-w-0 flex-col gap-1">
    <h1 class="truncate text-[20px]/7 font-medium tracking-[-0.015em] text-ink-1">{{ title }}</h1>
    <p v-if="description || $slots.description" class="text-[13px]/5 tracking-[-0.005em] text-pretty text-ink-3">
      <slot name="description">{{ description }}</slot>
    </p>
  </header>
</template>
