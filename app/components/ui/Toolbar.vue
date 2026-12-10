<!-- The row under the top bar on list pages: search and filters on the left, a short fact on the right -->
<template>
  <div class="flex min-h-14 flex-wrap items-center gap-2 px-5 py-3">
    <slot />
    <span class="min-w-0 flex-1" />
    <span v-if="$slots.meta" class="text-[12px]/4 text-ink-4 tabular-nums"><slot name="meta" /></span>
  </div>
</template>
