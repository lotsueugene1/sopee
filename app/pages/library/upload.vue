<script setup lang="ts">
import { PhFileArrowUp, PhListNumbers, PhSlidersHorizontal } from '@phosphor-icons/vue'
import { ClipboardPaste, FileText, FileUp, LoaderCircle, TriangleAlert, X } from 'lucide-vue-next'
import { DOC_TYPES, REVIEW_INTERVALS, intervalLabel, nextDocumentNumber, type DocType } from '#shared/library'

/*
 * Import a document from Word, PDF, Markdown or text. The file is read in the browser and turned
 * into Markdown you can check and correct; it's created as a draft and opens in the editor, and
 * goes through approval like any new document.
 */
definePageMeta({ crumbs: [{ label: 'Library', to: '/library' }, { label: 'Import' }] })
useHead({ title: 'Import a document · Sopee' })

const sopee = useSopee()
const { departments, members, me, org, canEdit } = sopee
const { notify } = useToast()
onMounted(() => {
  if (!canEdit.value) navigateTo('/library', { replace: true })
})

const source = ref<{ name: string; kind: ImportKind } | null>(null)
const markdown = ref('')
const warnings = ref<string[]>([])
const readError = ref('')
const reading = ref(false)
const tab = ref<'preview' | 'markdown'>('preview')
const dragging = ref(false)
const pasting = ref(false)

const form = reactive({ title: '', docType: 'sop' as DocType, departmentId: '', ownerId: '', interval: 12, ack: false })
watch([departments, () => me.value?.id], () => {
  if (!form.departmentId) form.departmentId = departments.value[0]?.id ?? ''
  if (!form.ownerId) form.ownerId = me.value?.id ?? ''
}, { immediate: true })
onMounted(() => (form.interval = org.value.defaultReviewMonths))
const owners = computed(() => members.value.filter((m) => m.access !== 'viewer'))
const intervals = computed(() => [...new Set([...REVIEW_INTERVALS, org.value.defaultReviewMonths])].sort((a, b) => a - b))
const number = computed(() => nextDocumentNumber(departments.value.find((d) => d.id === form.departmentId)))

const KIND_LABEL: Record<ImportKind, string> = { markdown: 'Markdown', text: 'Text', docx: 'Word', pdf: 'PDF' }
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
    // Guess the type from the name: "... policy", "... checklist"
    const name = `${form.title} ${file.name}`.toLowerCase()
    form.docType = /polic/.test(name) ? 'policy' : /checklist/.test(name) ? 'checklist' : /work instruction|\bwi\b/.test(name) ? 'work_instruction' : 'sop'
    tab.value = 'preview'
    pasting.value = false
  } catch (e) {
    readError.value = e instanceof Error ? e.message : 'Could not read that file.'
  } finally {
    reading.value = false
  }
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
  tab.value = 'markdown'
  nextTick(() => document.getElementById('imp-md')?.focus())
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
  await navigateTo(`/library/${r.data.id}/edit`)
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
          </div>
          <p v-if="readError" class="flex max-w-md items-start gap-1.5 text-left text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ readError }}</p>
        </div>

        <!-- check what came in -->
        <template v-else>
          <div class="flex min-w-0 items-center gap-2.5">
            <FileText class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
            <span class="min-w-0 truncate text-[13px] font-medium text-ink-1">{{ source.name }}</span>
            <UiPill>{{ KIND_LABEL[source.kind] }}</UiPill>
            <span class="grow" />
            <div class="flex rounded-[8px] bg-surface-well p-0.5 ring-[0.5px] ring-line-soft" role="tablist" aria-label="View">
              <button
                v-for="t in (['preview', 'markdown'] as const)" :key="t" type="button" role="tab" :aria-selected="tab === t"
                class="h-[26px] rounded-[6px] px-2.5 text-[12.5px] font-medium" :class="tab === t ? 'bg-surface-pill text-ink-1 shadow-sm' : 'text-ink-3 hover:text-ink-2'"
                @click="tab = t"
              >{{ t === 'preview' ? 'Preview' : 'Markdown' }}</button>
            </div>
            <UiButton size="sm" variant="ghost" icon aria-label="Choose a different file" title="Choose a different file" @click="clear"><X aria-hidden="true" /></UiButton>
          </div>
          <ul v-if="warnings.length" class="flex flex-col gap-1 rounded-lg bg-warn-soft p-3 text-[12.5px]/5 text-ink-2" role="note">
            <li v-for="w in warnings" :key="w" class="flex items-start gap-1.5"><TriangleAlert class="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" /> {{ w }}</li>
          </ul>
          <UiCard class="min-w-0">
            <div v-if="tab === 'preview'" class="px-6 py-5 sm:px-8">
              <div v-if="markdown.trim()" class="sp-prose" v-html="renderMarkdown(markdown)" />
              <p v-else class="text-[13px] text-ink-4">Nothing to show yet.</p>
            </div>
            <div v-else class="p-3">
              <label for="imp-md" class="sr-only">Markdown</label>
              <textarea
                id="imp-md" v-model="markdown" rows="24" maxlength="500000" spellcheck="false"
                class="sp-field h-auto min-h-[420px] resize-y py-2 font-mono text-[12px]/5"
                placeholder="## 1. Purpose&#10;&#10;Why this procedure exists.&#10;&#10;## 2. Procedure&#10;&#10;1. First step&#10;2. Next step"
              />
              <p class="mt-1.5 px-1 text-[11.5px] text-ink-4">Lines starting with ## become sections. You can also fix things in the editor after importing.</p>
            </div>
          </UiCard>
        </template>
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
                  <label for="imp-type" class="mb-1 block text-[12px] font-medium text-ink-2">Type</label>
                  <select id="imp-type" v-model="form.docType" class="sp-field">
                    <option v-for="(t, key) in DOC_TYPES" :key="key" :value="key">{{ t.label }}</option>
                  </select>
                </div>
                <div>
                  <label for="imp-dept" class="mb-1 block text-[12px] font-medium text-ink-2">Department</label>
                  <select id="imp-dept" v-model="form.departmentId" class="sp-field">
                    <option v-if="!departments.length" value="">General</option>
                    <option v-for="d in departments" :key="d.id" :value="d.id">{{ d.name }}</option>
                  </select>
                </div>
              </div>
              <div>
                <label for="imp-owner" class="mb-1 block text-[12px] font-medium text-ink-2">Owner</label>
                <select id="imp-owner" v-model="form.ownerId" class="sp-field">
                  <option v-for="m in owners" :key="m.id" :value="m.id">{{ m.name }}{{ m.id === me?.id ? ' (you)' : '' }}</option>
                </select>
              </div>
              <div>
                <label for="imp-interval" class="mb-1 block text-[12px] font-medium text-ink-2">Review every</label>
                <select id="imp-interval" v-model.number="form.interval" class="sp-field">
                  <option v-for="m in intervals" :key="m" :value="m">{{ intervalLabel(m) }}</option>
                </select>
              </div>
              <label class="flex items-start gap-2.5">
                <input v-model="form.ack" type="checkbox" class="mt-[3px] size-3.5 accent-[var(--accent)]">
                <span class="text-[12.5px]/5 text-ink-1">Everyone confirms they’ve read each new version</span>
              </label>
            </fieldset>
            <p class="text-[12px] text-ink-4">Numbered <span class="font-mono text-ink-2">{{ number }}</span>. Nothing is in force until its first version is approved.</p>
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
            {{ source ? 'No headings found, so it will be one section. Add ## headings to split it.' : 'Each heading becomes a section that approvers review and decisions are matched to.' }}
          </p>
        </UiTray>
      </aside>
    </div>
  </div>
</template>
