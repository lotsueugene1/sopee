<script setup lang="ts">
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'

/** The default slot brings its own padding, or is a form. A yes-or-no question is UiConfirmDialog instead. */
const open = defineModel<boolean>('open', { default: false })
const { title, description, width = 520, focusTitle = false } = defineProps<{
  title?: string
  description?: string
  /** Its widest, in pixels: it never comes closer than 16px to the window's edges */
  width?: number
  /** Focus the title when it opens, not the first focusable thing: for a dialog to read whose first button is at the end */
  focusTitle?: boolean
}>()
const heading = useTemplateRef<{ $el: HTMLElement }>('heading')
function onOpen(e: Event) {
  if (!focusTitle) return
  e.preventDefault()
  heading.value?.$el.focus()
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent
        class="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card"
        :style="{ width: `min(${width}px, calc(100vw - 32px))` }"
        @open-auto-focus="onOpen"
      >
        <div class="sp-card-row">
          <DialogTitle ref="heading" :tabindex="focusTitle ? -1 : undefined" class="text-[15px] font-semibold text-ink-1 outline-none"><slot name="title">{{ title }}</slot></DialogTitle>
          <DialogDescription class="text-[12px] text-ink-4"><slot name="description">{{ description }}</slot></DialogDescription>
        </div>
        <slot />
        <div v-if="$slots.footer" class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <slot name="footer" />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
