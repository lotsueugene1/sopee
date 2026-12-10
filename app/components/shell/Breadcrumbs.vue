<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'

const crumbs = useCrumbs()
</script>

<!-- Sits after the workspace in the header trail, so every crumb gets a leading chevron -->
<template>
  <ol class="flex min-w-0 items-center gap-2.5">
    <li v-for="(c, i) in crumbs" :key="i" class="flex min-w-0 items-center gap-2.5" :class="i === crumbs.length - 1 ? 'shrink' : 'shrink-0'">
      <ChevronRight class="size-3.5 shrink-0 text-ink-5" :stroke-width="2" aria-hidden="true" />
      <NuxtLink
        v-if="c.to && i < crumbs.length - 1"
        :to="c.to"
        class="truncate rounded-[5px] text-[13px]/5 font-medium tracking-[-0.01em] whitespace-nowrap text-ink-2 outline-offset-2 transition-colors hover:text-ink-1"
      >{{ c.label }}</NuxtLink>
      <span
        v-else
        class="truncate text-[13px]/5 font-medium tracking-[-0.01em] whitespace-nowrap text-ink-1"
        :aria-current="i === crumbs.length - 1 ? 'page' : undefined"
      >{{ c.label }}</span>
    </li>
  </ol>
</template>
