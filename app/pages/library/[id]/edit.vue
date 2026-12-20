<script setup lang="ts">
import { PhCheckCircle, PhListNumbers, PhSealCheck, PhSlidersHorizontal } from '@phosphor-icons/vue'
import { CircleAlert, CloudCheck, CloudOff, LoaderCircle, Send, Trash2, TriangleAlert } from 'lucide-vue-next'
import { CHANGE_TYPES, type ChangeType } from '#shared/workflow'
import { DOC_TYPES, intervalLabel } from '#shared/library'

/*
 * Writing a new version of a document (or its first one). The whole document is one draft:
 * it autosaves as you type, is sent through the approval rules when it's ready, and publishes
 * as a new version once the last step signs it. Until then the current version stays in force.
 */
const route = useRoute()
const sopee = useSopee()
const { documentById, me, isAdmin } = sopee
const { notify } = useToast()
const { calendarDay } = useFormat()

const id = String(route.params.id)
const doc = computed(() => documentById(id))
if (!doc.value) throw createError({ statusCode: 404, statusMessage: 'Document not found', fatal: true })

definePageMeta({
  crumbs: ({ params, sopee }) => {
    const d = sopee.documentById(String(params.id))
    return [{ label: 'Library', to: '/library' }, { label: d ? `${d.number} ${d.title}` : 'Document', to: `/library/${params.id}` }, { label: d?.status === 'draft' ? 'First version' : 'New version' }]
  },
})
useHead({ title: () => `Editing ${doc.value?.title ?? 'document'} · Sopee` })

const draft = computed(() => doc.value?.openDraft ?? null)
const first = computed(() => doc.value?.status === 'draft')
const withApprovers = computed(() => !!draft.value && draft.value.status !== 'draft')
const signedAlready = computed(() => draft.value?.approvers.filter((a) => a.action === 'approved') ?? [])
// One note per person: someone asked at two steps (an admin step, say) asks for changes at both at once
const changeNotes = computed(() => [...new Map((draft.value?.approvers ?? []).filter((a) => a.action === 'changes_requested' && a.note).map((a) => [a.person.id, a])).values()])
const canDiscard = computed(() => !!draft.value && (isAdmin.value || draft.value.proposedBy?.id === me.value?.id))

// ── open the draft ────────────────────────────────────────────────────────────────────────
const form = reactive({ markdown: '', title: '', rationale: '', changeType: '' as ChangeType | '', effectiveOn: null as string | null })
const ready = ref(false)
const openError = ref('')

async function load() {
  const d = draft.value
  if (!d) return
  Object.assign(form, { markdown: d.after, title: d.title, rationale: d.summary, changeType: d.changeType ?? '', effectiveOn: d.effectiveOn ?? null })
  // Let the autosave watcher see the loaded values first, so opening the draft isn't an edit
  await nextTick()
  ready.value = true
}
onMounted(async () => {
  if (!doc.value || doc.value.archived) return navigateTo(`/library/${id}`, { replace: true })
  if (me.value?.access === 'viewer') return navigateTo(`/library/${id}`, { replace: true })
  if (!draft.value) {
    const r = await sopee.openDocumentDraft(id)
    if (r.error) {
      openError.value = r.error
      return
    }
  }
  await load()
})

// ── autosave ──────────────────────────────────────────────────────────────────────────────
type SaveState = 'saved' | 'dirty' | 'saving' | 'error'
const saveState = ref<SaveState>('saved')
const saveError = ref('')
let timer: ReturnType<typeof setTimeout> | null = null
let inflight: Promise<void> | null = null

watch(form, () => {
  if (!ready.value) return
  saveState.value = 'dirty'
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void save(), 1500)
}, { deep: true })

async function save(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  if (inflight) await inflight
  if (saveState.value !== 'dirty' && saveState.value !== 'error') return
  saveState.value = 'saving'
  const snapshot = JSON.stringify(form)
  inflight = (async () => {
    const r = await sopee.saveDocumentDraft(id, {
      markdown: form.markdown, title: form.title.trim(), rationale: form.rationale.trim(), changeType: form.changeType || null, effectiveOn: form.effectiveOn,
    })
    if (r.error) {
      saveState.value = 'error'
      saveError.value = r.error
    } else {
      // Typing during the save leaves it dirty, and the watcher has already scheduled the next one
      saveState.value = JSON.stringify(form) === snapshot ? 'saved' : 'dirty'
      saveError.value = ''
    }
  })()
  await inflight
  inflight = null
}
const flush = () => save()

function beforeUnload(e: BeforeUnloadEvent) {
  if (saveState.value === 'saved') return
  void save()
  e.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
onBeforeRouteLeave(async () => {
  await flush()
  return saveState.value !== 'error' || window.confirm('Your latest edits could not be saved. Leave anyway?')
})

const SAVE_LABEL: Record<SaveState, string> = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Not saved' }

// ── outline and readiness ─────────────────────────────────────────────────────────────────
const sections = computed(() => outline(form.markdown))
const unfilled = computed(() => unfilledHeadings(form.markdown))
const changed = computed(() => !!draft.value && form.markdown.trim() !== draft.value.before.trim())

const { preview } = useApprovalPreview(() => doc.value && {
  documentId: doc.value.id,
  documentOwnerId: doc.value.owner?.id ?? null,
  impactedTeams: doc.value.department ? [doc.value.department.name] : [],
  text: [form.title.trim(), form.rationale.trim(), form.markdown].filter(Boolean).join('\n').slice(0, 20_000),
  changeType: form.changeType || null,
})

const problems = computed(() => {
  const p: string[] = []
  if (!form.markdown.trim()) p.push('Write the document first.')
  else if (!first.value && !changed.value) p.push('Nothing has changed yet. Edit the document first.')
  if (unfilled.value.length) p.push(`Replace the template guidance under ${unfilled.value.length === 1 ? `“${unfilled.value[0]}”` : `${unfilled.value.length} headings`}.`)
  if (!first.value && form.title.trim().length < 3) p.push('Say what’s changing in a few words.')
  if (!form.changeType) p.push('Choose what kind of change this is.')
  if (!first.value && !form.rationale.trim()) p.push('Say why it’s changing, so approvers have context.')
  if (preview.value && !preview.value.stages.length) p.push('Nobody can approve this under the current rules.')
  return p
})

// ── send, finish, discard ─────────────────────────────────────────────────────────────────
const tried = ref(false)
const sending = ref(false)
const actionError = ref('')

async function send() {
  tried.value = true
  actionError.value = ''
  if (problems.value.length || sending.value) return
  sending.value = true
  try {
    await flush()
    if (saveState.value === 'error') {
      actionError.value = saveError.value
      return
    }
    const r = await sopee.submitDocumentDraft(id)
    if (r.error) {
      actionError.value = r.error
      return
    }
    notify(`${r.data?.ref} sent for approval`)
    await navigateTo(`/review/${r.data?.ref}`)
  } finally {
    sending.value = false
  }
}

async function done() {
  await flush()
  if (saveState.value === 'error') return
  await sopee.refresh()
  await navigateTo(`/review/${draft.value?.ref}`)
}

const discarding = ref(false)
async function discard() {
  if (timer) clearTimeout(timer)
  saveState.value = 'saved'
  const r = await sopee.discardDocumentDraft(id)
  if (r.error) {
    actionError.value = r.error
    return
  }
  notify(r.data?.deletedDocument ? 'Draft document deleted' : 'Draft discarded')
  await navigateTo(r.data?.deletedDocument ? '/library' : `/library/${id}`)
}

const propertiesOpen = ref(false)
const typeLabel = computed(() => (doc.value ? DOC_TYPES[doc.value.docType]?.label : undefined) ?? 'Document')
</script>

<template>
  <div v-if="doc" class="mx-auto grid w-full max-w-[1320px] min-w-0 gap-6 px-4 pt-7 pb-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_340px]">
    <UiPageHeader>
      <template #actions>
        <span
          class="flex items-center gap-1.5 text-[12px] text-ink-4 max-sm:sr-only" role="status" aria-live="polite"
          :class="saveState === 'error' && '!text-bad'" :title="saveState === 'error' ? saveError : undefined"
        >
          <LoaderCircle v-if="saveState === 'saving'" class="size-3.5 animate-spin" aria-hidden="true" />
          <CloudOff v-else-if="saveState === 'error'" class="size-3.5" aria-hidden="true" />
          <CloudCheck v-else class="size-3.5" aria-hidden="true" />
          {{ SAVE_LABEL[saveState] }}
        </span>
        <UiButton v-if="canDiscard && ready" variant="ghost" @click="discarding = true"><Trash2 aria-hidden="true" /> Discard</UiButton>
        <UiButton v-if="withApprovers" variant="primary" :disabled="!ready" @click="done"><PhCheckCircle :size="15" weight="fill" aria-hidden="true" /> Done editing</UiButton>
        <UiButton v-else variant="primary" :disabled="!ready || sending" @click="send"><Send aria-hidden="true" /> {{ sending ? 'Sending…' : 'Send for approval' }}</UiButton>
      </template>
    </UiPageHeader>

    <div class="flex min-w-0 flex-col gap-4">
      <header class="flex min-w-0 flex-col gap-1">
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="font-mono text-[13px] text-ink-4">{{ doc.number }}</span>
          <h1 class="truncate text-[20px]/7 font-medium tracking-[-0.015em] text-ink-1">{{ doc.title }}</h1>
          <UiStatusPill v-if="draft" :status="draft.status" />
        </div>
        <p class="text-[13px]/5 text-ink-3">
          <template v-if="first">First version. Nothing is in force until it’s approved.</template>
          <template v-else>New version of <span class="font-mono text-[12px]">{{ doc.versionLabel }}</span>. The current version stays in force until this one is approved.</template>
        </p>
      </header>

      <div v-if="withApprovers" class="flex gap-2.5 rounded-lg bg-warn-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-warn/30" role="note">
        <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
        <div class="min-w-0">
          <p class="font-medium text-ink-1">This draft is with its approvers ({{ draft?.ref }}).</p>
          <p>
            Your edits save to it as you type<template v-if="signedAlready.length">, and send it back to everyone who already signed ({{ signedAlready.map((a) => a.person.name).join(', ') }})</template>.
          </p>
          <ul v-if="changeNotes.length" class="mt-1.5 flex flex-col gap-1">
            <li v-for="a in changeNotes" :key="a.person.id"><strong class="font-medium">{{ a.person.name }} asked for changes:</strong> {{ a.note }}</li>
          </ul>
        </div>
      </div>

      <UiCard class="min-w-0 overflow-visible">
        <div v-if="openError" class="flex items-start gap-2 p-6 text-[13px] text-bad" role="alert"><CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {{ openError }}</div>
        <div v-else-if="!ready" class="flex items-center gap-2 p-6 text-[13px] text-ink-4"><LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Opening the draft…</div>
        <LibraryEditor v-else :markdown="form.markdown" @change="form.markdown = $event" />
      </UiCard>
      <p class="text-[12px]/5 text-ink-4">
        Section headings (the largest two sizes) split the document into sections: approvers see changes section by section, and Sopee matches decisions to them. Start a quote with <code class="font-mono">[!WARNING]</code> or <code class="font-mono">[!NOTE]</code> to make it a callout.
      </p>
    </div>

    <aside class="flex min-w-0 flex-col gap-3">
      <UiTray :icon="PhSealCheck" :title="withApprovers ? 'The change' : 'Send for approval'">
        <form class="flex flex-col gap-3.5 px-4 py-4" @submit.prevent="send">
          <div>
            <label for="ed-title" class="mb-1 block text-[12px] font-medium text-ink-2">What’s changing <span v-if="first" class="font-normal text-ink-4">(optional)</span></label>
            <input
              id="ed-title" v-model="form.title" class="sp-field" maxlength="140"
              :placeholder="first ? `First version of ${doc.title}` : 'e.g. Refunds over $500 need a manager'" :aria-invalid="tried && !first && form.title.trim().length < 3"
            >
          </div>
          <div>
            <label for="ed-type" class="mb-1 block text-[12px] font-medium text-ink-2">Kind of change</label>
            <select id="ed-type" v-model="form.changeType" class="sp-field" :aria-invalid="tried && !form.changeType">
              <option value="" disabled>Choose one</option>
              <option v-for="(t, key) in CHANGE_TYPES" :key="key" :value="key">{{ t.label }}: {{ t.hint.charAt(0).toLowerCase() + t.hint.slice(1) }}</option>
            </select>
          </div>
          <div>
            <label for="ed-why" class="mb-1 block text-[12px] font-medium text-ink-2">Why <span v-if="first" class="font-normal text-ink-4">(optional)</span></label>
            <textarea
              id="ed-why" v-model="form.rationale" rows="3" maxlength="2000" class="sp-field h-auto resize-y py-2 text-[13px]/5"
              :placeholder="first ? 'What this document is for, and who asked for it' : 'What was decided, by whom, and where'" :aria-invalid="tried && !first && !form.rationale.trim()"
            />
          </div>
          <SopEffectiveDate id="ed-effective" v-model="form.effectiveOn" />
          <ul v-if="tried && problems.length" class="flex flex-col gap-1 text-[12.5px] text-bad" role="alert">
            <li v-for="p in problems" :key="p" class="flex items-start gap-1.5"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ p }}</li>
          </ul>
          <p v-else-if="unfilled.length" class="flex items-start gap-1.5 text-[12px]/5 text-warn">
            <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> Template guidance is still under {{ unfilled.slice(0, 3).map((h) => `“${h}”`).join(', ') }}{{ unfilled.length > 3 ? '…' : '' }}.
          </p>
          <p v-if="actionError" class="flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ actionError }}</p>
        </form>
        <div class="border-t-[0.5px] border-line-soft bg-surface-well/60 px-4 py-4">
          <p class="sp-label mb-2">Who will approve</p>
          <SopApprovalPreview :preview="preview" :effective-on="form.effectiveOn" :ownerless="!doc.owner" />
        </div>
      </UiTray>

      <UiTray :icon="PhSlidersHorizontal" title="Properties">
        <template #actions><UiButton size="sm" variant="ghost" @click="propertiesOpen = true">Edit</UiButton></template>
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-4 py-3 text-[12.5px]">
          <dt class="text-ink-4">Type</dt><dd class="text-ink-1">{{ typeLabel }}</dd>
          <dt class="text-ink-4">Department</dt><dd class="truncate text-ink-1">{{ doc.department?.name ?? 'None' }}</dd>
          <dt class="text-ink-4">Owner</dt><dd class="truncate text-ink-1">{{ doc.owner?.name ?? 'Nobody' }}</dd>
          <dt class="text-ink-4">Review</dt><dd class="text-ink-1">{{ intervalLabel(doc.reviewIntervalMonths) }}</dd>
          <dt class="text-ink-4">Read receipt</dt><dd class="text-ink-1">{{ doc.requiresAcknowledgment ? 'Staff confirm they’ve read it' : 'Not required' }}</dd>
          <template v-if="form.effectiveOn"><dt class="text-ink-4">In force</dt><dd class="text-ink-1">From {{ calendarDay(form.effectiveOn) }}</dd></template>
        </dl>
      </UiTray>

      <UiTray :icon="PhListNumbers" title="Outline" :meta="`${sections.length} ${sections.length === 1 ? 'section' : 'sections'}`">
        <ol v-if="sections.length" class="px-2 py-2">
          <li
            v-for="(s, i) in sections" :key="i" class="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-ink-3"
            :style="{ paddingLeft: `${8 + Math.max(0, s.level - 2) * 14}px` }"
          >
            <span class="truncate">{{ s.heading }}</span>
            <TriangleAlert v-if="unfilled.includes(s.heading)" class="size-3 shrink-0 text-warn" aria-label="Still has template guidance" />
          </li>
        </ol>
        <p v-else class="px-4 py-3 text-[12.5px] text-ink-4">Add a heading to start the first section.</p>
      </UiTray>
    </aside>

    <UiConfirmDialog
      v-model:open="discarding" danger
      :title="first ? 'Delete this draft document?' : 'Discard this draft?'"
      :description="first ? `${doc.number} was never published, so discarding its draft deletes the document. This can’t be undone.` : 'Your edits are thrown away. The current version stays in force.'"
      :confirm-label="first ? 'Delete document' : 'Discard draft'" @confirm="discard"
    />
    <LibraryPropertiesDialog v-model:open="propertiesOpen" :document="doc" />
  </div>
</template>
