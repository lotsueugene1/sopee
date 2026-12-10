<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ submit: [note: string] }>()
const note = ref('')
watch(open, (v) => v && (note.value = ''))

function submit() {
  if (!note.value.trim()) return
  emit('submit', note.value.trim())
  open.value = false
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <form @submit.prevent="submit">
          <div class="sp-card-row">
            <DialogTitle class="text-[15px] font-semibold text-ink-1">Request changes</DialogTitle>
            <DialogDescription class="mt-0.5 text-[12px] text-ink-4">Sopee redrafts the revision using your note, then sends it back for review.</DialogDescription>
          </div>
          <div class="p-4">
            <label for="rc-note" class="mb-1.5 block text-[12px] font-medium text-ink-2">What should change?</label>
            <textarea id="rc-note" v-model="note" rows="4" required class="sp-field h-auto py-2 leading-5" placeholder="For example: keep the 30-day window for enterprise customers." />
          </div>
          <div class="sp-card-foot flex justify-end gap-2">
            <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
            <UiButton variant="primary" type="submit" :disabled="!note.trim()">Send back</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
