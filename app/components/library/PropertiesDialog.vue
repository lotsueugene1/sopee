<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { REVIEW_INTERVALS, addMonths, intervalLabel, type DocType } from '#shared/library'
import type { SopDocument } from '#shared/types/sopee'

/** A document's control properties. Its number never changes, even when it moves department. */
const open = defineModel<boolean>('open', { default: false })
const { document: doc } = defineProps<{ document: SopDocument }>()
const sopee = useSopee()
const { me } = sopee
const { notify } = useToast()
const { calendarDay } = useFormat()

const form = reactive({ title: '', docType: 'sop' as DocType, departmentId: '', ownerId: '', interval: 12, ack: false })
const error = ref('')
const busy = ref(false)
const allowed = computed(() => canManageDocument(doc, me.value))
const ownerOptions = useOwnerOptions()
const intervalOptions = computed(() => [...new Set([...REVIEW_INTERVALS, doc.reviewIntervalMonths])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: intervalLabel(m) })))

watch(open, (v) => {
  if (!v) return
  error.value = ''
  Object.assign(form, {
    title: doc.title, docType: doc.docType, departmentId: doc.department?.id ?? '', ownerId: doc.owner?.id ?? '',
    interval: doc.reviewIntervalMonths, ack: doc.requiresAcknowledgment,
  })
}, { immediate: true })

// Where the next review lands with the new interval, counted like the server: from the later of the last "still current" review and the version in force
const nextReview = computed(() => {
  if (!doc.versions?.length) return null
  const reviewed = doc.reviews.filter((r) => r.outcome === 'current').map((r) => r.at.slice(0, 10)).sort().at(-1)
  const from = [reviewed, doc.versions[0]?.effectiveOn].filter(Boolean).sort().at(-1)
  return from ? addMonths(from, form.interval) : null
})

async function save() {
  error.value = ''
  if (!form.title.trim()) {
    error.value = 'Give the document a title.'
    return
  }
  busy.value = true
  const patch: Parameters<typeof sopee.updateDocument>[1] = {}
  if (form.title.trim() !== doc.title) patch.title = form.title.trim()
  if (form.docType !== doc.docType) patch.docType = form.docType
  if (form.departmentId && form.departmentId !== doc.department?.id) patch.departmentId = form.departmentId
  if (form.ownerId && form.ownerId !== doc.owner?.id) patch.ownerId = form.ownerId
  if (form.interval !== doc.reviewIntervalMonths) patch.reviewIntervalMonths = form.interval
  if (form.ack !== doc.requiresAcknowledgment) patch.requiresAcknowledgment = form.ack
  const r = Object.keys(patch).length ? await sopee.updateDocument(doc.id, patch) : { error: null }
  busy.value = false
  if (r.error) {
    error.value = r.error
    return
  }
  if (Object.keys(patch).length) notify('Properties saved')
  open.value = false
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row">
          <DialogTitle class="text-[15px] font-semibold text-ink-1">Properties of {{ doc.number }}</DialogTitle>
          <DialogDescription class="text-[12px] text-ink-4">
            {{ allowed ? 'Every change is recorded in the audit log. The number stays the same.' : 'Only the document’s owner or an admin can change these.' }}
          </DialogDescription>
        </div>
        <form id="doc-props" class="sp-scroll flex flex-col gap-4 p-5" @submit.prevent="save">
          <fieldset :disabled="!allowed || busy" class="flex flex-col gap-4">
            <div>
              <label for="dp-title" class="mb-1 block text-[12px] font-medium text-ink-2">Title</label>
              <input id="dp-title" v-model="form.title" class="sp-field" maxlength="200" required>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Type</p>
                <UiPicker :model-value="[form.docType]" :options="DOC_TYPE_OPTIONS" single variant="field" label="Type" @update:model-value="(v) => (form.docType = v[0] as DocType)" />
              </div>
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2">Department</p>
                <TeamPicker
                  :model-value="form.departmentId ? [form.departmentId] : []" by="id" noun="department" single variant="field" label="Department" empty-label="General"
                  @update:model-value="(v) => (form.departmentId = v[0] ?? '')"
                />
              </div>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Owner</p>
                <UiPicker
                  :model-value="form.ownerId ? [form.ownerId] : []" :options="ownerOptions" single variant="field" label="Owner" placeholder="Find a person"
                  empty-label="Choose an owner" @update:model-value="(v) => (form.ownerId = v[0] ?? '')"
                />
              </div>
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Review every</p>
                <UiPicker
                  :model-value="[String(form.interval)]" :options="intervalOptions" single variant="field" label="Review every"
                  :describedby="nextReview ? 'dp-next-review' : undefined" @update:model-value="(v) => (form.interval = Number(v[0]))"
                />
                <p v-if="nextReview" id="dp-next-review" class="mt-1 text-[11.5px]/4 text-ink-4">Next review {{ calendarDay(nextReview) }}</p>
              </div>
            </div>
            <label class="flex items-start gap-2.5">
              <input v-model="form.ack" type="checkbox" class="mt-[3px] size-3.5 accent-[var(--accent)]">
              <span>
                <span class="block text-[13px] text-ink-1">Everyone confirms they’ve read each new version</span>
                <span class="block text-[11.5px]/4 text-ink-4">Turning it on asks everyone to acknowledge the version in force now.</span>
              </span>
            </label>
          </fieldset>
        </form>
        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p v-if="error" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
          <DialogClose as-child><UiButton :disabled="busy">{{ allowed ? 'Cancel' : 'Close' }}</UiButton></DialogClose>
          <UiButton v-if="allowed" variant="primary" type="submit" form="doc-props" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</UiButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
