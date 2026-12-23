<script setup lang="ts">
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, VisuallyHidden } from 'reka-ui'

const COLLAPSED_KEY = 'sopee:sidebar-collapsed'
const collapsed = useSidebarCollapsed()
const mobileOpen = ref(false)
const route = useRoute()
// A workspace that couldn't be loaded can't be used: a notice takes the place of its pages (your own account page still opens).
// The page isn't rendered then, on purpose, so Nuxt warns in development that <NuxtPage> went unused (NUXT_E4011).
const { status } = useSopee()
const closed = computed(() => route.path !== '/account' && status.value === 'error')

onMounted(() => (collapsed.value = localStorage.getItem(COLLAPSED_KEY) === '1'))
watch(collapsed, (v) => localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0'))
watch(() => route.fullPath, () => (mobileOpen.value = false))
useBackgroundWork()
</script>

<template>
  <div class="flex h-dvh overflow-hidden bg-surface-rail">
    <a href="#main" class="sr-only z-50 rounded-md bg-surface-card px-3 py-1.5 text-xs focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>

    <aside
      data-sidebar
      class="hidden shrink-0 border-r-[0.5px] border-line transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block"
      :class="collapsed ? 'w-14' : 'w-[224px]'"
    >
      <ShellAppSidebar :collapsed="collapsed" collapsible @toggle="collapsed = !collapsed" />
    </aside>

    <DialogRoot v-model:open="mobileOpen">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-40 bg-surface-overlay lg:hidden" />
        <DialogContent class="fixed inset-y-0 left-0 z-50 w-[264px] border-r-[0.5px] border-line shadow-pop lg:hidden">
          <VisuallyHidden>
            <DialogTitle>Navigation</DialogTitle>
            <DialogDescription>Pages and your account</DialogDescription>
          </VisuallyHidden>
          <ShellAppSidebar closable @close="mobileOpen = false" />
        </DialogContent>
      </DialogPortal>
    </DialogRoot>

    <div class="flex min-w-0 flex-1 flex-col bg-surface-app">
      <ShellDemoCopyBanner />
      <ShellAppHeader @menu="mobileOpen = true" />
      <main id="main" class="sp-scroll relative min-h-0 flex-1">
        <ShellWorkspaceNotice v-if="closed" />
        <slot v-else />
      </main>
    </div>
    <ShellCommandPalette />
    <ShellToast />
  </div>
</template>
