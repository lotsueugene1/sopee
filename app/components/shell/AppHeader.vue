<script setup lang="ts">
import { PhList, PhMagnifyingGlass } from '@phosphor-icons/vue'

const emit = defineEmits<{ menu: [] }>()
const palette = useCommandPalette()
const { orgId } = useSopee()

const iconButton = 'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-2'
</script>

<template>
  <!-- On a phone a page's buttons get a line of their own under the bar (see #sp-header-actions) -->
  <header class="flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] border-line bg-surface-app pr-4 pl-5 max-lg:pl-3 max-sm:h-auto max-sm:flex-wrap max-sm:gap-y-2.5 max-sm:py-3">
    <button type="button" class="-ml-1 lg:hidden" :class="iconButton" aria-label="Open navigation" @click="emit('menu')">
      <PhList :size="18" weight="bold" aria-hidden="true" />
    </button>
    <!-- On wide screens the sidebar carries the Sopee name. Where the sidebar is tucked away (phones,
         tablets) the bar reads "sopee / workspace", so the workspace isn't taken for the app's name. -->
    <NuxtLink to="/" class="flex shrink-0 items-center rounded-[5px] text-ink-1 outline-offset-2 lg:hidden" aria-label="Sopee home">
      <BrandWordmark :size="20" />
    </NuxtLink>
    <span class="shrink-0 text-[17px]/5 font-light text-ink-5 lg:hidden" aria-hidden="true">/</span>
    <!-- The workspace never gives way; on a phone a name too long for the bar is shortened with an ellipsis -->
    <div class="flex min-w-0 shrink-0 max-sm:shrink"><ShellOrgSwitcher /></div>
    <!-- The trail takes only the room a page's buttons leave, and hides whole rather than leave a stray chevron -->
    <nav aria-label="Breadcrumb" class="@container flex min-w-0 flex-1 items-center overflow-hidden max-sm:hidden">
      <ShellBreadcrumbs class="@max-[4rem]:invisible" />
    </nav>
    <span class="min-w-0 flex-1 sm:hidden" />
    <!-- Pages put their actions here through UiPageHeader. Without the sidebar they scroll sideways when
         they don't fit; on a phone they sit on their own line under the bar, which pages without any skip. -->
    <div id="sp-header-actions" class="flex shrink-0 items-center gap-2 empty:hidden max-lg:min-w-0 max-lg:shrink max-lg:overflow-x-auto max-lg:scrollbar-none max-sm:order-last max-sm:basis-full" />
    <button type="button" class="md:hidden" :class="iconButton" aria-label="Search" aria-haspopup="dialog" @click="palette.show()">
      <PhMagnifyingGlass :size="17" weight="bold" aria-hidden="true" />
    </button>
    <ShellNotifications v-if="orgId" />
  </header>
</template>
