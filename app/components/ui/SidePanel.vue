<script setup lang="ts">
import type { Component } from 'vue'
import { PhX } from '@phosphor-icons/vue'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'

/** Beside the page on wide screens, which it pushes over; on narrower ones it slides in over the page */
const open = defineModel<boolean>('open', { default: false })
const { title, icon } = defineProps<{
  /** Without one there's no header or close button, and its first section names it */
  title?: string
  /** Phosphor icon, drawn filled */
  icon?: Component
}>()
defineOptions({ inheritAttrs: false })
const wide = useWideScreen()
const headingId = useId()
</script>

<template>
  <!-- In view while the page scrolls under the top bar -->
  <aside
    v-if="wide && open" v-bind="$attrs" class="sticky top-0 flex h-[calc(100dvh-3.5rem)] w-[320px] shrink-0 flex-col self-start border-l-[0.5px] border-line bg-surface-app"
    :aria-labelledby="title ? headingId : undefined"
  >
    <header v-if="title" class="flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] border-line pr-3 pl-4">
      <component :is="icon" v-if="icon" :size="16" weight="fill" class="shrink-0 text-ink-4" aria-hidden="true" />
      <h2 :id="headingId" class="min-w-0 flex-1 truncate text-[14px]/5 font-medium tracking-[-0.005em] text-ink-1">{{ title }}</h2>
      <UiButton icon size="sm" variant="ghost" :aria-label="`Close ${title}`" title="Close" @click="open = false"><PhX aria-hidden="true" /></UiButton>
    </header>
    <div class="sp-scroll min-h-0 flex-1"><slot /></div>
  </aside>
  <DialogRoot v-else-if="!wide && title" v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-surface-overlay" />
      <Transition
        enter-active-class="transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-opacity motion-reduce:duration-150"
        enter-from-class="translate-x-full motion-reduce:translate-x-0 motion-reduce:opacity-0"
        leave-active-class="transition-transform duration-150 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-opacity"
        leave-to-class="translate-x-full motion-reduce:translate-x-0 motion-reduce:opacity-0"
      >
        <DialogContent v-bind="$attrs" class="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-line bg-surface-app shadow-pop outline-none sm:w-[320px] sm:border-l-[0.5px]" :aria-describedby="undefined">
          <header class="flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] border-line pr-3 pl-4">
            <component :is="icon" v-if="icon" :size="16" weight="fill" class="shrink-0 text-ink-4" aria-hidden="true" />
            <DialogTitle class="min-w-0 flex-1 truncate text-[14px]/5 font-medium tracking-[-0.005em] text-ink-1">{{ title }}</DialogTitle>
            <UiButton icon size="sm" variant="ghost" :aria-label="`Close ${title}`" title="Close" @click="open = false"><PhX aria-hidden="true" /></UiButton>
          </header>
          <div class="sp-scroll min-h-0 flex-1"><slot /></div>
        </DialogContent>
      </Transition>
    </DialogPortal>
  </DialogRoot>
</template>
