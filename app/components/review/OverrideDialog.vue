<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'

/** Admin override: approves every remaining step on behalf of its approvers, with a reason */
const open = defineModel<boolean>('open', { default: false })
const { waitingOn = [], changes = 1 } = defineProps<{ waitingOn?: string[]; changes?: number }>()
const emit = defineEmits<{ submit: [reason: string] }>()
const reason = ref('')
watch(open, (v) => v && (reason.value = ''))

const list = (names: string[]) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
function submit() {
  if (!reason.value.trim()) return
  emit('submit', reason.value.trim())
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
            <DialogTitle class="text-[15px] font-semibold text-ink-1">Admin override</DialogTitle>
            <DialogDescription class="mt-0.5 text-[12px]/4 text-ink-4">
              Approves every remaining step<template v-if="waitingOn.length"> on behalf of {{ list(waitingOn) }}</template> and publishes {{ changes > 1 ? `all ${changes} changes together` : 'the change' }}. Your reason is written on each step you sign and kept in the audit log.
            </DialogDescription>
          </div>
          <div class="p-4">
            <label for="override-reason" class="mb-1.5 block text-[12px] font-medium text-ink-2">Why can’t this wait for the approvers?</label>
            <textarea id="override-reason" v-model="reason" rows="3" required maxlength="2000" class="sp-field h-auto py-2 leading-5" placeholder="For example: Linda is on leave and the change takes effect on Monday." />
          </div>
          <div class="sp-card-foot flex justify-end gap-2">
            <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
            <UiButton variant="primary" type="submit" :disabled="!reason.trim()">Override and publish</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
