<script setup lang="ts">
import { ArrowLeft, FileUp, TriangleAlert } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { REVIEW_INTERVALS, TEMPLATES, intervalLabel, nextDocumentNumber, type DocType, type Template } from '#shared/library'

/*
 * New document: pick how to start (a template, a blank page, or importing a file), then the
 * control details. It's created as a draft and opens in the editor; nothing is in force until
 * its first version is approved.
 */
const open = defineModel<boolean>('open', { default: false })
const sopee = useSopee()
const { departments, me, org } = sopee
const { notify } = useToast()

const step = ref<'start' | 'details'>('start')
const template = ref<Template | null>(null)
const form = reactive({ title: '', docType: 'sop' as DocType, departmentId: '', ownerId: '', interval: 12, ack: false })
const error = ref('')
const busy = ref(false)

watch(open, (v) => {
  if (!v) return
  step.value = 'start'
  template.value = null
  error.value = ''
  Object.assign(form, { title: '', docType: 'sop', departmentId: departments.value[0]?.id ?? '', ownerId: me.value?.id ?? '', interval: org.value.defaultReviewMonths, ack: false })
})

function choose(t: Template) {
  template.value = t
  if (t.id !== 'blank') form.docType = t.id
  step.value = 'details'
  nextTick(() => document.getElementById('nd-title')?.focus())
}

const intervals = computed(() => [...new Set([...REVIEW_INTERVALS, org.value.defaultReviewMonths])].sort((a, b) => a - b))
const intervalOptions = computed(() => intervals.value.map((m) => ({ value: String(m), label: intervalLabel(m) })))
const ownerOptions = useOwnerOptions()
const preview = computed(() => nextDocumentNumber(departments.value.find((d) => d.id === form.departmentId)))

async function create() {
  error.value = ''
  if (!form.title.trim()) return (error.value = 'Give the document a title')
  busy.value = true
  const r = await sopee.createDocument({
    title: form.title.trim(), docType: form.docType, departmentId: form.departmentId || undefined, ownerId: form.ownerId || undefined,
    reviewIntervalMonths: form.interval, requiresAcknowledgment: form.ack, markdown: template.value!.markdown, origin: template.value!.id,
  })
  busy.value = false
  if (r.error || !r.data) return (error.value = r.error ?? 'Could not create the document.')
  notify(`${r.data.number} created as a draft`)
  open.value = false
  await navigateTo(`/library/${r.data.id}/edit`)
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[min(680px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row flex items-start gap-2">
          <UiButton v-if="step === 'details'" size="sm" variant="ghost" class="-ml-2 sp-btn-icon" aria-label="Back to templates" @click="step = 'start'"><ArrowLeft aria-hidden="true" /></UiButton>
          <div class="min-w-0">
            <DialogTitle class="text-[15px] font-medium text-ink-1">{{ step === 'start' ? 'New document' : template?.label }}</DialogTitle>
            <DialogDescription class="text-[12px] text-ink-4">{{ step === 'start' ? 'Choose how to start. It stays a draft until its first version is approved.' : 'Details you can change later, except the number.' }}</DialogDescription>
          </div>
        </div>

        <div v-if="step === 'start'" class="sp-scroll grid gap-2 p-4 sm:grid-cols-2">
          <button
            v-for="t in TEMPLATES" :key="t.id" type="button"
            class="flex flex-col gap-1 rounded-lg p-3 text-left ring-[0.5px] ring-line-field hover:bg-surface-hover focus-visible:ring-accent-line"
            @click="choose(t)"
          >
            <span class="text-[13px] font-medium text-ink-1">{{ t.label }}</span>
            <span class="text-[12px]/4 text-ink-4">{{ t.description }}</span>
          </button>
          <NuxtLink to="/library/upload" class="flex flex-col gap-1 rounded-lg p-3 ring-[0.5px] ring-line-field hover:bg-surface-hover" @click="open = false">
            <span class="flex items-center gap-1.5 text-[13px] font-medium text-ink-1"><FileUp class="size-3.5" aria-hidden="true" /> Import a file</span>
            <span class="text-[12px]/4 text-ink-4">Word, PDF, Markdown or text</span>
          </NuxtLink>
        </div>

        <form v-else id="new-doc" class="sp-scroll flex flex-col gap-4 p-5" @submit.prevent="create">
          <div>
            <label for="nd-title" class="mb-1 block text-[12px] font-medium text-ink-2">Title</label>
            <input id="nd-title" v-model="form.title" class="sp-field" maxlength="200" placeholder="e.g. Customer refund procedure" required>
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
                describedby="nd-owner-hint" @update:model-value="(v) => (form.ownerId = v[0] ?? '')"
              />
              <p id="nd-owner-hint" class="mt-1 text-[11.5px]/4 text-ink-4">Keeps it current and reviews it on schedule.</p>
            </div>
            <div>
              <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Review every</p>
              <UiPicker :model-value="[String(form.interval)]" :options="intervalOptions" single variant="field" label="Review every" @update:model-value="(v) => (form.interval = Number(v[0]))" />
            </div>
          </div>
          <label class="flex items-start gap-2.5">
            <input v-model="form.ack" type="checkbox" class="mt-[3px] size-3.5 accent-[var(--accent)]">
            <span>
              <span class="block text-[13px] text-ink-1">Everyone confirms they’ve read each new version</span>
              <span class="block text-[11.5px]/4 text-ink-4">For procedures people must follow. Sopee tracks who has acknowledged which version.</span>
            </span>
          </label>
          <p class="text-[12px] text-ink-4">It will be numbered <span class="font-mono text-ink-2">{{ preview }}</span>. Numbers never change, even if it moves department.</p>
        </form>

        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p v-if="error" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
          <DialogClose as-child><UiButton :disabled="busy">Cancel</UiButton></DialogClose>
          <UiButton v-if="step === 'details'" variant="primary" type="submit" form="new-doc" :disabled="busy">{{ busy ? 'Creating…' : 'Create and edit' }}</UiButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
