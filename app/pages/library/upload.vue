<script setup lang="ts">
import { PhFileArrowUp, PhListNumbers, PhSlidersHorizontal } from '@phosphor-icons/vue'
import { ClipboardPaste, FileText, FileUp, LoaderCircle, TriangleAlert, X } from 'lucide-vue-next'
import { REVIEW_INTERVALS, intervalLabel, type DocType } from '#shared/library'
import { DOCUMENT_SOURCES, isDocumentSource, type DocumentSource } from '#shared/integrations'

/*
 * Import a document from Word, PDF, Markdown or text, or from a connected Google Docs or Notion.
 * A file is read in the browser; either way it becomes Markdown you can check and correct, is
 * created as a draft that opens in the editor, and goes through approval like any new document.
 */
definePageMeta({ crumbs: [{ label: 'Library', to: '/library' }, { label: 'Import' }] })
useHead({ title: 'Import a document · Sopee' })

const sopee = useSopee()
const { departments, me, org, canEdit, isAdmin } = sopee
const { notify } = useToast()
onMounted(() => {
  if (!canEdit.value) navigateTo('/library', { replace: true })
})

const source = ref<{ name: string; kind: ImportKind | DocumentSource } | null>(null)
const markdown = ref('')
const warnings = ref<string[]>([])
const readError = ref('')
const reading = ref(false)
/** Bumped for each file read or paste, so the editor opens on the new text */
const opened = ref(0)
const dragging = ref(false)
const pasting = ref(false)

const form = reactive({ title: '', docType: 'sop' as DocType, departmentId: '', ownerId: '', interval: 12, ack: false })
watch([departments, () => me.value?.id], () => {
  if (!form.departmentId) form.departmentId = departments.value[0]?.id ?? ''
  if (!form.ownerId) form.ownerId = me.value?.id ?? ''
}, { immediate: true })
onMounted(() => (form.interval = org.value.defaultReviewMonths))
const ownerOptions = useOwnerOptions()
const intervalOptions = computed(() => [...new Set([...REVIEW_INTERVALS, org.value.defaultReviewMonths])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: intervalLabel(m) })))

const KIND_LABEL: Record<ImportKind | DocumentSource, string> = { markdown: 'Markdown', text: 'Text', docx: 'Word', pdf: 'PDF', google_docs: 'Google Docs', notion: 'Notion' }
const sections = computed(() => outline(markdown.value))

async function read(file: File | undefined | null) {
  if (!file) return
  readError.value = ''
  reading.value = true
  try {
    const r = await importFile(file)
    source.value = { name: file.name, kind: r.kind }
    markdown.value = r.markdown
    warnings.value = r.warnings
    form.title = r.title?.slice(0, 200) || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 200)
    guessType(`${form.title} ${file.name}`)
    pasting.value = false
    opened.value++
  } catch (e) {
    readError.value = e instanceof Error ? e.message : 'Could not read that file.'
  } finally {
    reading.value = false
  }
}
// Guess the type from the name: "... policy", "... checklist"
function guessType(name: string) {
  const n = name.toLowerCase()
  form.docType = /polic/.test(n) ? 'policy' : /checklist/.test(n) ? 'checklist' : /work instruction|\bwi\b/.test(n) ? 'work_instruction' : 'sop'
}

// Google Docs and Notion, once an admin has connected them
const integrations = useIntegrations()
onMounted(() => integrations.loadSetup())
const sources = computed(() => DOCUMENT_SOURCES.map((id) => integrations.byId(id)!))
const connectedSources = computed(() => sources.value.filter((s) => s.connection?.status === 'connected'))
const connectable = computed(() => isAdmin.value && sources.value.some((s) => s.state === 'available'))
const picking = ref<DocumentSource | null>(null)
const pickerOpen = computed({ get: () => !!picking.value, set: (v) => !v && (picking.value = null) })
const lastSource = ref<DocumentSource>('google_docs')
function openSource(id: DocumentSource) {
  lastSource.value = id
  picking.value = id
}
const route = useRoute()
onMounted(() => {
  const from = String(route.query.from ?? '')
  if (isDocumentSource(from)) openSource(from)
})
function fromSource(doc: { title: string; markdown: string; warnings: string[] }) {
  readError.value = ''
  source.value = { name: doc.title, kind: lastSource.value }
  markdown.value = doc.markdown
  warnings.value = doc.warnings
  form.title = doc.title.slice(0, 200)
  guessType(doc.title)
  pasting.value = false
  opened.value++
}

function onDrop(e: DragEvent) {
  dragging.value = false
  void read(e.dataTransfer?.files?.[0])
}
function startPaste() {
  pasting.value = true
  source.value = { name: 'Pasted text', kind: 'markdown' }
  markdown.value = ''
  warnings.value = []
  opened.value++
}
function clear() {
  source.value = null
  markdown.value = ''
  warnings.value = []
  readError.value = ''
  pasting.value = false
}

const error = ref('')
const busy = ref(false)
async function create() {
  error.value = ''
  if (!markdown.value.trim()) return (error.value = 'There’s no text to import.')
  if (!form.title.trim()) return (error.value = 'Give the document a title.')
  busy.value = true
  const r = await sopee.createDocument({
    title: form.title.trim(), docType: form.docType, departmentId: form.departmentId || undefined, ownerId: form.ownerId || undefined,
    reviewIntervalMonths: form.interval, requiresAcknowledgment: form.ack, markdown: markdown.value, origin: `import:${source.value?.kind ?? 'markdown'}`,
  })
  busy.value = false
  if (r.error || !r.data) return (error.value = r.error ?? 'Could not create the document.')
  notify(`${r.data.number} imported as a draft`)
  await navigateTo(`/library/${r.data.id}?edit=1`)
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-[1320px] min-w-0 flex-col gap-6 px-4 pt-7 pb-10 sm:px-8">
    <UiPageHeader title="Import a document" description="Bring in an existing SOP or policy from Word, PDF, Markdown or text. It’s read on your computer, becomes a draft you can correct, and goes through approval before it’s in force." />

    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div class="flex min-w-0 flex-col gap-3">
        <!-- choose a file -->
        <div
          v-if="!source"
          class="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center transition-colors"
          :class="dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface-card'"
          @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="onDrop"
        >
          <span class="grid size-10 place-items-center rounded-full bg-surface-well text-ink-3 ring-[0.5px] ring-line-soft">
            <LoaderCircle v-if="reading" class="size-5 animate-spin" aria-hidden="true" />
            <PhFileArrowUp v-else :size="20" weight="fill" aria-hidden="true" />
          </span>
          <div>
            <p class="text-[14px] font-medium text-ink-1">{{ reading ? 'Reading the file…' : 'Drop a file here' }}</p>
            <p class="mt-0.5 text-[12.5px] text-ink-4">Word (.docx), PDF, Markdown or text, up to 20 MB</p>
          </div>
          <div class="flex flex-wrap justify-center gap-2">
            <label class="sp-btn sp-btn-primary cursor-pointer" :class="reading && 'pointer-events-none opacity-60'">
              <FileUp aria-hidden="true" /> Choose a file
              <input type="file" :accept="IMPORT_ACCEPT" class="sr-only" :disabled="reading" @change="read(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''">
            </label>
            <UiButton :disabled="reading" @click="startPaste"><ClipboardPaste aria-hidden="true" /> Paste text</UiButton>
            <UiButton v-for="s in connectedSources" :key="s.id" :disabled="reading" @click="openSource(s.id as DocumentSource)"><BrandLogo :name="s.logo!" :size="15" /> {{ s.name }}</UiButton>
          </div>
          <p v-if="connectable && !connectedSources.length" class="text-[12.5px] text-ink-4">
            Your SOPs are in Google Docs or Notion? <NuxtLink to="/integrations" class="text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink-1">Connect them</NuxtLink> to import from there.
          </p>
          <p v-if="readError" class="flex max-w-md items-start gap-1.5 text-left text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ readError }}</p>
        </div>

        <!-- check what came in -->
        <template v-else>
          <div class="flex min-w-0 items-center gap-2.5">
            <FileText class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
            <span class="min-w-0 truncate text-[13px] font-medium text-ink-1">{{ source.name }}</span>
            <UiPill v-if="!pasting">{{ KIND_LABEL[source.kind] }}</UiPill>
            <span class="grow" />
            <UiButton size="sm" variant="ghost" icon :aria-label="pasting || isDocumentSource(source.kind) ? 'Start over' : 'Choose a different file'" :title="pasting || isDocumentSource(source.kind) ? 'Start over' : 'Choose a different file'" @click="clear"><X aria-hidden="true" /></UiButton>
          </div>
          <ul v-if="warnings.length" class="flex flex-col gap-1 rounded-lg bg-warn-soft p-3 text-[12.5px]/5 text-ink-2" role="note">
            <li v-for="w in warnings" :key="w" class="flex items-start gap-1.5"><TriangleAlert class="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" /> {{ w }}</li>
          </ul>
          <UiCard class="min-w-0 overflow-visible">
            <LibraryEditor
              :key="opened" :markdown="markdown" :autofocus="pasting"
              :placeholder="pasting ? 'Paste your document here. Formatting from Word or Google Docs carries over.' : undefined"
              @change="markdown = $event"
            />
          </UiCard>
          <p class="text-[12px]/5 text-ink-4">
            Fix anything that didn’t come across right. Section and subsection headings split it into sections: add one from the toolbar, or type <kbd class="font-mono">/</kbd>.
          </p>
        </template>
        <LibrarySourceDialog v-if="picking" v-model:open="pickerOpen" :source="picking" @imported="fromSource" />
      </div>

      <aside class="flex min-w-0 flex-col gap-3">
        <UiTray :icon="PhSlidersHorizontal" title="Details">
          <form id="imp-form" class="flex flex-col gap-3.5 px-4 py-4" @submit.prevent="create">
            <fieldset :disabled="!source || busy" class="flex flex-col gap-3.5">
              <div>
                <label for="imp-title" class="mb-1 block text-[12px] font-medium text-ink-2">Title</label>
                <input id="imp-title" v-model="form.title" class="sp-field" maxlength="200" placeholder="e.g. Customer refund procedure">
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Type</p>
                  <UiPicker :model-value="[form.docType]" :options="DOC_TYPE_OPTIONS" single variant="field" label="Type" @update:model-value="(v) => (form.docType = v[0] as DocType)" />
                </div>
                <div>
                  <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Department</p>
                  <TeamPicker
                    :model-value="form.departmentId ? [form.departmentId] : []" by="id" noun="department" single variant="field" label="Department" empty-label="General"
                    @update:model-value="(v) => (form.departmentId = v[0] ?? '')"
                  />
                </div>
              </div>
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Owner</p>
                <UiPicker
                  :model-value="form.ownerId ? [form.ownerId] : []" :options="ownerOptions" single variant="field" label="Owner" placeholder="Find a person"
                  @update:model-value="(v) => (form.ownerId = v[0] ?? '')"
                />
              </div>
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Review every</p>
                <UiPicker :model-value="[String(form.interval)]" :options="intervalOptions" single variant="field" label="Review every" @update:model-value="(v) => (form.interval = Number(v[0]))" />
              </div>
              <label class="flex items-start gap-2.5">
                <input v-model="form.ack" type="checkbox" class="mt-[3px] size-3.5 accent-[var(--accent)]">
                <span class="text-[12.5px]/5 text-ink-1">Everyone confirms they’ve read each new version</span>
              </label>
            </fieldset>
            <p class="text-[12px] text-ink-4">Nothing is in force until its first version is approved.</p>
            <p v-if="error" class="flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
            <UiButton variant="primary" type="submit" :disabled="!source || !markdown.trim() || busy">{{ busy ? 'Importing…' : 'Import and edit' }}</UiButton>
          </form>
        </UiTray>
        <UiTray :icon="PhListNumbers" title="Sections" :meta="source ? `${sections.length} found` : 'After you choose a file'">
          <ol v-if="sections.length" class="sp-scroll max-h-[360px] px-2 py-2">
            <li
              v-for="(s, i) in sections" :key="i" class="flex h-7 items-center rounded-md px-2 text-[12.5px] text-ink-3"
              :style="{ paddingLeft: `${8 + Math.max(0, s.level - 2) * 14}px` }"
            ><span class="truncate">{{ s.heading }}</span></li>
          </ol>
          <p v-else class="px-4 py-3 text-[12.5px]/5 text-ink-4">
            {{ source ? 'No headings found, so it will be one section. Add a section heading to split it.' : 'Each heading becomes a section that approvers review and decisions are matched to.' }}
          </p>
        </UiTray>
      </aside>
    </div>
  </div>
</template>
