<script setup lang="ts">
import { PhList, PhMagnifyingGlass } from '@phosphor-icons/vue'

const emit = defineEmits<{ menu: [] }>()
const palette = useCommandPalette()

const iconButton = 'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-2'
</script>

<template>
  <header class="flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] border-line bg-surface-app pr-4 pl-5 max-lg:pl-3">
    <button type="button" class="-ml-1 lg:hidden" :class="iconButton" aria-label="Open navigation" @click="emit('menu')">
      <PhList :size="18" weight="bold" aria-hidden="true" />
    </button>
    <nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-2.5 overflow-hidden">
      <ShellOrgSwitcher class="shrink-0" />
      <ShellBreadcrumbs class="max-sm:hidden" />
    </nav>
    <span class="min-w-0 flex-1" />
    <!-- Pages put their actions here through UiPageHeader -->
    <div id="sp-header-actions" class="flex shrink-0 items-center gap-2 empty:hidden max-sm:min-w-0 max-sm:shrink max-sm:overflow-x-auto max-sm:[scrollbar-width:none]" />
    <button type="button" class="md:hidden" :class="iconButton" aria-label="Search" aria-haspopup="dialog" @click="palette.show()">
      <PhMagnifyingGlass :size="17" weight="bold" aria-hidden="true" />
    </button>
  </header>
</template>
