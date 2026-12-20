<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { addMonths, intervalLabel } from '#shared/library'
import type { SopDocument } from '#shared/types/sopee'

/*
 * The periodic review: the owner confirms the document still matches how the work is done, or
 * records what needs revising and starts a new version. Signed with the reviewer's name.
 */
const open = defineModel<boolean>('open', { default: false })
const { document: doc } = defineProps<{ document: SopDocument }>()
const sopee = useSopee()
const { notify } = useToast()
const { calendarDay, today } = useFormat()

const outcome = ref<'current' | 'needs_revision'>('current')
const note = ref('')
const error = ref('')
const busy = ref(false)
watch(open, (v) => {
  if (!v) return
  outcome.value = 'current'
  note.value = ''
  error.value = ''
})
const nextIfCurrent = computed(() => addMonths(today(), doc.reviewIntervalMonths))
const signer = computed(() => sopee.me.value?.name ?? 'you')

async function save() {
  error.value = ''
  if (outcome.value === 'needs_revision' && !note.value.trim()) {
    error.value = 'Say what needs revising.'
    return
  }
  busy.value = true
  const r = await sopee.reviewDocument(doc.id, outcome.value, note.value.trim())
  if (r.error) {
    busy.value = false
    error.value = r.error
    return
  }
  if (outcome.value === 'current') {
    busy.value = false
    notify(`Review recorded. Next review ${calendarDay(r.data?.nextReviewOn ?? nextIfCurrent.value)}`)
    open.value = false
    return
  }
  // Needs revising: straight into a new version, unless one is already being written
  const draft = await sopee.openDocumentDraft(doc.id)
  busy.value = false
  open.value = false
  if (draft.error) {
    notify('Review recorded')
    error.value = draft.error
    return
  }
  notify('Review recorded. Revise the document, then send it for approval')
  await navigateTo(`/library/${doc.id}?edit=1`)
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row">
          <DialogTitle class="text-[15px] font-semibold text-ink-1">Review {{ doc.number }}</DialogTitle>
          <DialogDescription class="text-[12px] text-ink-4">
            Read version <span class="font-mono">{{ doc.versionLabel }}</span> and check it still matches how the work is done. Reviewed {{ intervalLabel(doc.reviewIntervalMonths).toLowerCase() }}.
          </DialogDescription>
        </div>
        <form id="doc-review" class="sp-scroll flex flex-col gap-3 p-5" @submit.prevent="save">
          <div class="flex flex-col gap-2" role="radiogroup" aria-label="Outcome">
            <label class="flex cursor-pointer gap-2.5 rounded-lg p-3 ring-[0.5px] ring-line-field hover:bg-surface-hover has-[:checked]:bg-accent-soft has-[:checked]:ring-accent-line">
              <input v-model="outcome" type="radio" name="dr-outcome" value="current" class="mt-0.5 accent-[var(--accent)]">
              <span>
                <span class="block text-[13px] font-medium text-ink-1">Still current</span>
                <span class="block text-[12px]/4 text-ink-4">No changes needed. The next review moves to {{ calendarDay(nextIfCurrent) }}.</span>
              </span>
            </label>
            <label class="flex cursor-pointer gap-2.5 rounded-lg p-3 ring-[0.5px] ring-line-field hover:bg-surface-hover has-[:checked]:bg-accent-soft has-[:checked]:ring-accent-line">
              <input v-model="outcome" type="radio" name="dr-outcome" value="needs_revision" class="mt-0.5 accent-[var(--accent)]">
              <span>
                <span class="block text-[13px] font-medium text-ink-1">Needs revising</span>
                <span class="block text-[12px]/4 text-ink-4">Opens a new version to edit. The review stays due until the revision is approved.</span>
              </span>
            </label>
          </div>
          <div>
            <label for="dr-note" class="mb-1 block text-[12px] font-medium text-ink-2">
              {{ outcome === 'needs_revision' ? 'What needs revising' : 'Note' }} <span v-if="outcome === 'current'" class="font-normal text-ink-4">(optional)</span>
            </label>
            <textarea id="dr-note" v-model="note" rows="3" maxlength="2000" class="sp-field h-auto resize-y py-2 text-[13px]/5" :aria-invalid="!!error && outcome === 'needs_revision' && !note.trim()" />
          </div>
          <p class="text-[12px]/5 text-ink-4">Signed as <strong class="font-medium text-ink-2">{{ signer }}</strong> and recorded in the document’s history and the audit log.</p>
        </form>
        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p v-if="error" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
          <DialogClose as-child><UiButton :disabled="busy">Cancel</UiButton></DialogClose>
          <UiButton variant="primary" type="submit" form="doc-review" :disabled="busy">{{ busy ? 'Saving…' : outcome === 'current' ? 'Sign review' : 'Sign and revise' }}</UiButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
