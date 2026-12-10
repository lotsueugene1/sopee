<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { addMonths, retentionYears } from '#shared/library'
import type { SopDocument } from '#shared/types/sopee'

/** Retires a document: hidden from viewers, read-only, and kept for the retention period. */
const open = defineModel<boolean>('open', { default: false })
const { document: doc } = defineProps<{ document: SopDocument }>()
const sopee = useSopee()
const { org } = sopee
const { notify } = useToast()
const { calendarDay, today } = useFormat()

const reason = ref('')
const error = ref('')
const busy = ref(false)
watch(open, (v) => {
  if (!v) return
  reason.value = ''
  error.value = ''
})
const years = computed(() => retentionYears(org.value.documentRetentionYears, org.value.handlesPhi))
const keptUntil = computed(() => addMonths(today(), years.value * 12))
const pendingCount = computed(() => sopee.revisions.value.filter((r) => r.documentId === doc.id && ['draft', 'pending', 'changes_requested'].includes(r.status)).length)

async function archive() {
  error.value = ''
  if (reason.value.trim().length < 3) {
    error.value = 'Say why it’s being retired.'
    return
  }
  busy.value = true
  const r = await sopee.archiveDocument(doc.id, reason.value.trim())
  busy.value = false
  if (r.error) {
    error.value = r.error
    return
  }
  notify(`${doc.number} archived. Kept until ${calendarDay(r.data?.retainUntil ?? keptUntil.value)}`)
  open.value = false
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(500px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row">
          <DialogTitle class="text-[15px] font-semibold text-ink-1">Archive {{ doc.number }}?</DialogTitle>
          <DialogDescription class="text-[12px] text-ink-4">Retire it when it no longer applies, or another document replaces it.</DialogDescription>
        </div>
        <form id="doc-archive" class="sp-scroll flex flex-col gap-3 p-5" @submit.prevent="archive">
          <ul class="flex list-disc flex-col gap-1 pl-4 text-[12.5px]/5 text-ink-3">
            <li>It’s no longer in force. Viewers stop seeing it; members can still read it in the archive.</li>
            <li>It can’t be edited, and Sopee stops matching decisions to it.</li>
            <li v-if="pendingCount">{{ pendingCount === 1 ? 'The change waiting on it is' : `The ${pendingCount} changes waiting on it are` }} closed as out of date.</li>
            <li>
              Every version is kept until <strong class="font-medium text-ink-1">{{ calendarDay(keptUntil) }}</strong>
              ({{ years }} {{ years === 1 ? 'year' : 'years' }}<template v-if="org.handlesPhi && org.documentRetentionYears < years">, the minimum for health information</template>). An admin can restore it before then.
            </li>
          </ul>
          <div>
            <label for="da-reason" class="mb-1 block text-[12px] font-medium text-ink-2">Why it’s being retired</label>
            <textarea id="da-reason" v-model="reason" rows="2" maxlength="500" class="sp-field h-auto resize-y py-2 text-[13px]/5" placeholder="e.g. Replaced by OPS-014 Returns procedure" :aria-invalid="!!error" />
          </div>
        </form>
        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p v-if="error" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
          <DialogClose as-child><UiButton :disabled="busy">Cancel</UiButton></DialogClose>
          <UiButton variant="primary" type="submit" form="doc-archive" :disabled="busy">{{ busy ? 'Archiving…' : 'Archive' }}</UiButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
