<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'

/** Propose a change: choose the document, and its page opens in the editor, where the change is written and sent */
const open = defineModel<boolean>('open', { default: false })
const { documents } = useSopee()

const chosen = ref<string[]>([])
watch(open, (o) => o && (chosen.value = []))

// The archive is read-only, and a linked document is edited where it's kept
const options = computed(() => documents.value
  .filter((d) => d.status !== 'archived' && d.syncMode !== 'linked')
  .sort((a, b) => a.number.localeCompare(b.number))
  .map((d) => ({ value: d.id, label: `${d.number} ${d.title}`, hint: d.department?.name })))

async function edit() {
  const id = chosen.value[0]
  if (!id) return
  open.value = false
  await navigateTo({ path: `/library/${id}`, query: { edit: '1' } })
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <form @submit.prevent="edit">
          <div class="p-5">
            <DialogTitle class="text-[15px] font-semibold text-ink-1">Propose a change</DialogTitle>
            <DialogDescription class="mt-1.5 text-[13px]/5 text-ink-3">Choose the document to change. It opens in the editor; what you send goes to the people your approval rules choose, and is published once they approve.</DialogDescription>
            <div class="mt-4">
              <span class="mb-1 block text-[12px] font-medium text-ink-2" aria-hidden="true">Document</span>
              <UiPicker
                v-model="chosen" :options="options" single variant="field" label="Document"
                placeholder="Search number or title" empty-label="Choose a document" no-match-label="No document matches"
              />
            </div>
          </div>
          <div class="sp-card-foot flex justify-end gap-2">
            <DialogClose as-child><UiButton type="button">Cancel</UiButton></DialogClose>
            <UiButton variant="primary" type="submit" :disabled="!chosen.length">Edit</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
