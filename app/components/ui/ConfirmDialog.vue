<script setup lang="ts">
import { AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogOverlay, AlertDialogPortal, AlertDialogRoot, AlertDialogTitle } from 'reka-ui'

/** Asks before something that can't be undone from the UI, or that has effects worth spelling out (the default slot, under the description). */
const open = defineModel<boolean>('open', { default: false })
const { title, description, confirmLabel = 'Confirm', danger = false } = defineProps<{ title: string; description: string; confirmLabel?: string; danger?: boolean }>()
const emit = defineEmits<{ confirm: [] }>()
</script>

<template>
  <AlertDialogRoot v-model:open="open">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <AlertDialogContent class="fixed top-1/2 left-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="p-5">
          <AlertDialogTitle class="text-[15px] font-semibold text-ink-1">{{ title }}</AlertDialogTitle>
          <AlertDialogDescription class="mt-1.5 text-[13px]/5 text-ink-3">{{ description }}</AlertDialogDescription>
          <div v-if="$slots.default" class="mt-3 text-[13px]/5 text-ink-2"><slot /></div>
        </div>
        <div class="sp-card-foot flex justify-end gap-2">
          <AlertDialogCancel as-child><UiButton>Cancel</UiButton></AlertDialogCancel>
          <AlertDialogAction as-child>
            <UiButton variant="primary" :class="danger && '!bg-none !bg-bad !shadow-none hover:!bg-bad/90'" @click="emit('confirm')">{{ confirmLabel }}</UiButton>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
