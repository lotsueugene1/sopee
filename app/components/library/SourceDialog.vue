<script setup lang="ts">
import { FileText, LoaderCircle } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { providerById, type DocumentSource, type SourceDocument } from '#shared/integrations'

/** Picks a document in a connected app (Google Docs, Notion) and hands it back as Markdown to import. */
const { source } = defineProps<{ source: DocumentSource }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ imported: [doc: { title: string; markdown: string; url: string | null; warnings: string[] }] }>()
const { byId, listDocuments, importDocument } = useIntegrations()
const { timeAgo } = useFormat()

const name = computed(() => providerById(source)!.name)
const account = computed(() => byId(source)?.connection?.account_label || '')
const query = ref('')
const documents = ref<SourceDocument[]>([])
const loading = ref(false)
const importing = ref<string | null>(null)
const error = ref<string | null>(null)

let asked = 0
async function load() {
  const mine = ++asked
  loading.value = true
  const r = await listDocuments(source, query.value)
  if (mine !== asked) return
  loading.value = false
  error.value = r.error
  documents.value = r.documents
}
let timer: ReturnType<typeof setTimeout> | undefined
watch(query, () => {
  clearTimeout(timer)
  timer = setTimeout(load, 250)
})
watch(open, (v) => {
  if (!v) return
  query.value = ''
  documents.value = []
  error.value = null
  importing.value = null
  void load()
}, { immediate: true })

async function pick(d: SourceDocument) {
  if (importing.value) return
  importing.value = d.id
  error.value = null
  const r = await importDocument(source, d.id)
  importing.value = null
  if (r.error || !r.doc) {
    error.value = r.error
    return
  }
  open.value = false
  emit('imported', r.doc)
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[min(640px,calc(100dvh-32px))] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row flex items-start gap-3">
          <BrandLogo :name="source" :size="18" class="mt-0.5" />
          <div class="min-w-0">
            <DialogTitle class="text-[15px] font-semibold text-ink-1">Import from {{ name }}</DialogTitle>
            <DialogDescription class="mt-0.5 text-[12px] text-ink-4">
              <template v-if="source === 'notion'">Pages shared with Sopee from {{ account || 'Notion' }}, most recently edited first. To import another page, share it with Sopee in Notion.</template>
              <template v-else>Docs {{ account || 'the connected account' }} can open, most recently edited first.</template>
            </DialogDescription>
          </div>
        </div>
        <div class="border-b-[0.5px] border-line px-4 py-2.5">
          <UiSearch v-model="query" :placeholder="`Find in ${name}`" class="w-full!" />
        </div>
        <div class="min-h-[200px] flex-1 overflow-y-auto">
          <p v-if="error" role="alert" class="m-4 rounded-[8px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{{ error }}</p>
          <ul v-if="documents.length" :aria-busy="loading" class="py-1">
            <li v-for="d in documents" :key="d.id">
              <button type="button" class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none disabled:opacity-60" :disabled="!!importing" @click="pick(d)">
                <LoaderCircle v-if="importing === d.id" class="size-4 shrink-0 animate-spin text-ink-4" aria-hidden="true" />
                <FileText v-else class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[13px] font-medium text-ink-1">{{ d.title }}</span>
                  <span v-if="d.editedAt" class="block text-[12px] text-ink-4">Edited {{ timeAgo(d.editedAt) }}</span>
                </span>
                <span class="text-[12px] text-ink-4">{{ importing === d.id ? 'Importing…' : 'Import' }}</span>
              </button>
            </li>
          </ul>
          <p v-else-if="loading" class="flex items-center gap-2 px-4 py-6 text-[13px] text-ink-4"><LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Loading…</p>
          <UiEmpty v-else-if="!error" :title="query.trim() ? 'Nothing matches' : 'Nothing to import yet'" :body="query.trim() ? `No ${source === 'notion' ? 'page' : 'Doc'} is called anything like “${query.trim()}”.` : source === 'notion' ? 'Share a page with Sopee in Notion, then look again.' : 'The connected account has no Google Docs.'" />
        </div>
        <div class="sp-card-foot flex justify-end">
          <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
