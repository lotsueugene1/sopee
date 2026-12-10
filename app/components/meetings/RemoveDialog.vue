<script setup lang="ts">
import { AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogOverlay, AlertDialogPortal, AlertDialogRoot, AlertDialogTitle } from 'reka-ui'
import type { Meeting } from '#shared/types/sopee'

/** Takes the notetaker out of a call: keep what it recorded so far, or discard it. */
const open = defineModel<boolean>('open', { default: false })
const { meeting } = defineProps<{ meeting: Meeting | null }>()
const sopee = useSopee()
const { notify } = useToast()
const busy = ref<'keep' | 'discard' | null>(null)

async function remove(discard: boolean) {
  if (!meeting) return
  busy.value = discard ? 'discard' : 'keep'
  const r = await sopee.removeNotetaker(meeting.id, discard)
  busy.value = null
  open.value = false
  notify(r.error ?? (discard ? 'Notetaker removed. Nothing from the meeting was kept' : 'Notetaker removed. The transcript so far is on its way'))
}
</script>

<template>
  <AlertDialogRoot v-model:open="open">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <AlertDialogContent class="fixed top-1/2 left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="p-5">
          <AlertDialogTitle class="text-[15px] font-semibold text-ink-1">Remove the notetaker?</AlertDialogTitle>
          <AlertDialogDescription class="mt-1.5 text-[13px]/5 text-ink-3">It leaves the call now. Keep what it recorded until now as a transcript, or discard the recording so nothing from this meeting is kept.</AlertDialogDescription>
        </div>
        <div class="sp-card-foot flex flex-wrap justify-end gap-2">
          <AlertDialogCancel as-child><UiButton class="mr-auto">Cancel</UiButton></AlertDialogCancel>
          <UiButton :disabled="!!busy" class="!text-bad" @click="remove(true)">{{ busy === 'discard' ? 'Removing…' : 'Remove and discard' }}</UiButton>
          <UiButton variant="primary" :disabled="!!busy" @click="remove(false)">{{ busy === 'keep' ? 'Removing…' : 'Remove and keep' }}</UiButton>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
