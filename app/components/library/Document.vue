<script setup lang="ts">
import { PhChatsCircle, PhCheckCircle, PhClockCounterClockwise, PhGitPullRequest, PhInfo, PhListNumbers, PhSealCheck, PhSidebarSimple, PhSlidersHorizontal, PhUsersThree } from '@phosphor-icons/vue'
import { createReusableTemplate, useElementSize } from '@vueuse/core'
import { DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIndicator, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import {
  Archive, ArchiveRestore, ArrowRight, BookCheck, Building2, CalendarCheck, CalendarClock, Check, ChevronDown, CircleAlert, CircleDashed, Clock3, CloudCheck, CloudOff, Download, Ellipsis, FileDown, FileText,
  GitCommitHorizontal, GraduationCap, Hash, Headphones, Link2, LoaderCircle, MoveHorizontal, PenLine, Send, TableOfContents, Trash2, TriangleAlert, UserRound,
} from 'lucide-vue-next'
import { DOC_TYPES, REVIEW_INTERVALS, SIGNATURE_MEANING, addMonths, intervalLabel, isUnpublishedChange, reviewState } from '#shared/library'
import type { DocVersion } from '#shared/types/sopee'
import type { PickerOption } from '~/components/ui/Picker.vue'
import { stepOpen, type TrainingPage } from '#shared/training'
import { isUuid } from '#shared/utils/ids'

// The same page in the Library and under Training, where it's only for reading
const props = defineProps<{ documentKey: string; trainingId?: string }>()
const reading = computed(() => !!props.trainingId)

const { timeAgo, calendarDay, shortDate, today } = useFormat()
const route = useRoute()
const sopee = useSopee()
const { documentById, revisions, me, members, isAdmin } = sopee
const { notify } = useToast()

// By its id, or its number in any capitals
const doc = computed(() => documentById(props.documentKey) ?? sopee.documents.value.find((d) => d.number.toLowerCase() === props.documentKey.toLowerCase()))
if (!doc.value) throw createError({ statusCode: 404, statusMessage: 'Document not found', fatal: true })
useHead({ title: () => `${doc.value?.number ?? ''} ${doc.value?.title ?? 'Document'} · Sopee` })

// ── who can do what ───────────────────────────────────────────────────────────────────────
const canEdit = computed(() => !!me.value && me.value.access !== 'viewer')
const manage = computed(() => !!doc.value && canManageDocument(doc.value, me.value))
const hosted = computed(() => doc.value?.syncMode !== 'linked')
const live = computed(() => doc.value?.status === 'published')
const draft = computed(() => doc.value?.openDraft ?? null)

// ── versions ──────────────────────────────────────────────────────────────────────────────
const versions = computed(() => doc.value?.versions ?? [])
const HISTORY_SHOWN = 5
const showAllVersions = ref(false)
const history = computed(() => (showAllVersions.value ? versions.value : versions.value.slice(0, HISTORY_SHOWN)))
const inForce = computed(() => versionInForce(versions.value, today()))
const latest = computed(() => versions.value[0])
const headerNote = computed(() => latest.value && effectiveNote(latest.value.effectiveOn, versionDay(latest.value), today(), calendarDay))
const versionNote = (v: DocVersion) => effectiveNote(v.effectiveOn, versionDay(v), today(), calendarDay)
const revisionOf = (id: string | null) => (id ? revisions.value.find((r) => r.id === id) : undefined)
/** Who signed a version, in signing order: the last signature is the approval */
const signaturesOf = (v: DocVersion) => (revisionOf(v.revisionId)?.approvers ?? [])
  .filter((a) => a.action === 'approved' && a.signedName)
  .sort((a, b) => (a.actedAt ?? '').localeCompare(b.actedAt ?? ''))

// ── pending changes ───────────────────────────────────────────────────────────────────────
const pending = computed(() => revisions.value.filter((r) => r.documentId === doc.value?.id && (isUnpublishedChange(r.status) || (r.kind === 'document' && r.status === 'draft'))))
const pendingBySection = computed(() => new Map(pending.value.filter((r) => r.sectionId).map((r) => [r.sectionId, r])))

// ── review and acknowledgment ─────────────────────────────────────────────────────────────
const review = computed(() => (live.value && !reading.value ? reviewState(doc.value!.nextReviewOn, today()) : null))
const ackNeeded = computed(() => !!doc.value && needsAcknowledgment(doc.value, me.value?.id))
const acked = computed(() => {
  const d = doc.value
  if (!d?.requiresAcknowledgment || !live.value) return null
  const now = d.acknowledgments.filter((a) => a.version === d.version)
  const ids = new Set(now.map((a) => a.userId))
  return { done: now, waiting: members.value.filter((m) => !ids.has(m.id)), total: members.value.length }
})
const showAllAcks = ref(false)
const acking = ref(false)
async function acknowledge() {
  if (!doc.value || acking.value) return
  acking.value = true
  const r = await sopee.acknowledgeDocument(doc.value.id, doc.value.version)
  if (!r.error && reading.value) await Promise.all([loadTraining(), trainingStore.loadMine(true)])
  acking.value = false
  notify(r.error ?? `Thanks. Your acknowledgment of ${doc.value.versionLabel} is recorded`)
}

// What changed since the version they last confirmed, for someone asked to read a newer one
const lastRead = computed(() => {
  const d = doc.value
  const id = me.value?.id
  if (!d || !id) return null
  const mine = d.acknowledgments.filter((a) => a.userId === id && a.version < d.version)
  return mine.length ? Math.max(...mine.map((a) => a.version)) : null
})
const labelOf = (version: number) => versions.value.find((v) => v.version === version)?.label ?? String(version)
const changedNote = computed(() => versions.value.find((v) => v.version === doc.value?.version)?.summary ?? '')
const changedOpen = ref(false)
const changed = ref<{ before: string; after: string } | null>(null)
const changedFailed = ref(false)
async function loadChanged() {
  const d = doc.value
  const from = lastRead.value
  if (!d || from == null) return
  changedFailed.value = false
  const { data, error } = await (await backend()).from('document_version').select('version, markdown').eq('document_id', d.id).in('version', [from, d.version])
  const before = data?.find((v) => v.version === from)?.markdown
  const after = data?.find((v) => v.version === d.version)?.markdown
  if (error || before == null || after == null) return void (changedFailed.value = true)
  changed.value = { before, after }
}
function toggleChanged() {
  changedOpen.value = !changedOpen.value
  if (changedOpen.value && !changed.value) void loadChanged()
}
watch(() => `${doc.value?.id}:${doc.value?.version}:${lastRead.value}`, () => {
  changed.value = null
  changedOpen.value = false
})

// ── opened from a training: it says which, takes the reading, then leads on ─────────────────
const trainingStore = useTraining()
const fromTraining = ref<TrainingPage | null>(null)
async function loadTraining() {
  const tid = props.trainingId ?? ''
  if (!isUuid(tid)) {
    fromTraining.value = null
    return
  }
  fromTraining.value = (await trainingStore.loadPage(tid)).page
}
watch(() => [props.trainingId, sopee.orgId.value], loadTraining, { immediate: true })
/** This document's place in a training assigned to the reader */
const trainingStep = computed(() => {
  const t = fromTraining.value
  if (!t?.mine || t.status !== 'published' || !doc.value || !live.value) return null
  const i = t.steps.findIndex((s) => s.document.id === doc.value!.id)
  if (i < 0) return null
  const counted = t.steps.filter((s) => s.document.status === 'published')
  const next = t.steps.find((s, n) => n !== i && s.document.status === 'published' && !s.doneAt && stepOpen(t.steps, n, t.inOrder))
  const step = t.steps[i]!
  return { training: t, step, quiz: step.quiz?.status === 'published' ? step.quiz : null, done: counted.filter((s) => s.doneAt).length, total: counted.length, next }
})

// ── editing in place ──────────────────────────────────────────────────────────────────────
/** Hosted documents are edited here; linked ones in the tool they live in */
const editable = computed(() => canEdit.value && hosted.value && !doc.value?.archived && !reading.value)
const ed = reactive(useDocumentEditing(doc))
// Listen reads the title and the text aloud with the device's own voices, and stops when editing starts
const titleText = useTemplateRef<HTMLElement>('titleText')
const bodyText = useTemplateRef<HTMLElement>('bodyText')
const listen = useListen(() => [titleText.value, bodyText.value].filter((e): e is HTMLElement => !!e))
const canListen = computed(() => listen.supported && !!doc.value?.sections.length && !ed.editing)
watch(() => ed.editing, (on) => on && listen.close())
const router = useRouter()
// "?edit=1" (and "&section=3.2" for one section) opens the editor: links from elsewhere use it
onMounted(() => watch(() => route.query.edit, (v) => {
  if (!v) return
  const { edit: _e, section, ...rest } = route.query
  void router.replace({ query: rest, hash: route.hash })
  if (!editable.value) return
  const i = section ? doc.value!.sections.findIndex((s) => s.number === String(section)) : -1
  void ed.start(i >= 0 ? i : null)
}, { immediate: true }))

const cancelOpen = ref(false)
const discardOpen = ref(false)
function cancel() {
  if (!ed.onServer && ed.changed) cancelOpen.value = true
  else void ed.close()
}
const SAVE_LABEL = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Not saved' } as const
const signedAlready = computed(() => draft.value?.approvers.filter((a) => a.action === 'approved') ?? [])
// One note per person: someone asked at two steps (an admin step, say) asks for changes at both at once
const changeNotes = computed(() => [...new Map((draft.value?.approvers ?? []).filter((a) => a.action === 'changes_requested' && a.note).map((a) => [a.person.id, a])).values()])

/** While editing: how it goes for approval when it's sent */
const editNote = computed(() => {
  if (!ed.editing || ed.loading || ed.openError || ed.withApprovers) return null
  if (ed.first) return { blue: false, lead: 'First version.', text: 'Nothing is in force until it’s approved.' }
  const scoped = ed.labelOf(ed.scope)
  const c = ed.changes
  if (!ed.changed && scoped) return { blue: true, lead: `Changing “${scoped}”.`, text: 'It goes for approval as a change to this section. The rest of the document stays as it is.' }
  if (!ed.changed) return { blue: false, lead: 'Editing the whole document.', text: 'Change one section and it goes for approval as a change to that section; change more and it goes as a new version.' }
  if (ed.asSection) return { blue: true, lead: `1 section changed: “${ed.asSection.label}”.`, text: 'It goes for approval as a change to that section, and others can still change other sections meanwhile.' }
  const what = c.reshaped ? 'Sections added or removed'
    : c.parts.length > 1 ? `${c.parts.length} sections changed${scoped && c.parts.some((i) => i !== ed.scope) ? `, not just “${scoped}”` : ''}`
    : c.renamed ? 'A section heading changed' : '1 section changed'
  return { blue: false, lead: `${what}.`, text: `It goes for approval as a new version of the whole document.${ed.onServer ? ' It’s saved as a draft as you type.' : ''}` }
})

// ── details panel ─────────────────────────────────────────────────────────────────────────
const DETAILS_KEY = 'sopee:document-details'
const wide = useWideScreen()
const detailsOpen = ref(false)
const detailsToggle = useTemplateRef<{ $el: HTMLElement }>('detailsToggle')
onMounted(() => (detailsOpen.value = wide.value && localStorage.getItem(DETAILS_KEY) === '1'))
watch(detailsOpen, (open) => {
  if (wide.value) localStorage.setItem(DETAILS_KEY, open ? '1' : '0')
  if (!open && document.getElementById('document-details')?.contains(document.activeElement)) void nextTick(() => detailsToggle.value?.$el.focus())
})
// Over the page it opens only when asked to
watch(wide, (w) => !w && (detailsOpen.value = false))
// While editing, the form for sending it sits beside the editor, or under it on narrow screens
const [DefineSend, ReuseSend] = createReusableTemplate<{ flat?: boolean }>()

// ── reading layout ────────────────────────────────────────────────────────────────────────
// One choice for every document this browser opens
function remembered(key: string, fallback: boolean) {
  const on = ref(fallback)
  onMounted(() => (on.value = (localStorage.getItem(key) ?? (fallback ? '1' : '0')) === '1'))
  watch(on, (v) => localStorage.setItem(key, v ? '1' : '0'))
  return on
}
const fullWidth = remembered('sopee:document-full-width', false)
const contentsOn = remembered('sopee:document-contents', true)
const area = useTemplateRef<HTMLElement>('area')
const { width: areaWidth } = useElementSize(area)
const outline = computed(() => (doc.value?.sections ?? [])
  .filter((s) => s.heading && (s.depth ?? 2) > 0 && (s.depth ?? 2) <= 3)
  .map((s) => ({ id: `s-${s.number}`, label: s.heading!, depth: s.depth ?? 2 })))
// In the right margin, once it's wide enough to hold it
const contentsShown = computed(() => contentsOn.value && !ed.editing && outline.value.length >= 2 && areaWidth.value >= 768)
const { inView, go } = useSectionInView(() => (contentsShown.value ? outline.value.map((s) => s.id) : []))

// ── properties, changed in place ──────────────────────────────────────────────────────────
const inPlace = computed(() => !!doc.value && manage.value && !doc.value.archived && !ed.editing && !reading.value)
const ownerOptions = useOwnerOptions()
const ackOptions: PickerOption[] = [{ value: 'on', label: 'Required', hint: 'Everyone confirms each new version' }, { value: 'off', label: 'Not required' }]
// Counted like the server: from the later of the last "still current" review and the version in force
const reviewFrom = computed(() => {
  const d = doc.value
  if (!d?.versions?.length) return null
  const reviewed = d.reviews.filter((r) => r.outcome === 'current').map((r) => r.at.slice(0, 10)).sort().at(-1)
  return [reviewed, d.versions[0]?.effectiveOn].filter(Boolean).sort().at(-1) ?? null
})
const reviewOptions = computed<PickerOption[]>(() => {
  const months = [...new Set([...REVIEW_INTERVALS, doc.value?.reviewIntervalMonths ?? 12])].sort((a, b) => a - b)
  return months.map((m) => ({ value: String(m), label: intervalLabel(m), hint: reviewFrom.value ? `Next review ${calendarDay(addMonths(reviewFrom.value, m))}` : undefined }))
})
const reviewClass = computed(() => (review.value === 'overdue' ? 'text-bad' : review.value === 'due_soon' ? 'text-warn' : 'text-ink-1'))

async function saveProps(patch: Parameters<typeof sopee.updateDocument>[1]) {
  const r = await sopee.updateDocument(doc.value!.id, patch)
  if (r.error) notify(r.error)
}
const pick = (v: string[], current: string | undefined, save: (value: string) => void) => v[0] && v[0] !== current && save(v[0])

// An owner who isn't an admin gives up the right to change it, so they're asked first
// The dialog closes before it confirms, so who it goes to is kept apart from whether it's open
const handOver = reactive({ open: false, id: '', name: '' })
function chooseOwner(id: string) {
  const losesRights = me.value?.access !== 'owner' && me.value?.access !== 'admin' && doc.value?.owner?.id === me.value?.id
  if (!losesRights) return void saveProps({ ownerId: id })
  Object.assign(handOver, { open: true, id, name: members.value.find((m) => m.id === id)?.name ?? 'them' })
}

// ── actions ───────────────────────────────────────────────────────────────────────────────
const reviewOpen = ref(false)
const archiveOpen = ref(false)
const restoreOpen = ref(false)
const deleteOpen = ref(false)
const canDelete = computed(() => !!doc.value?.archived && isAdmin.value && doc.value.archived.retainUntil <= today())
/** Never published: nothing was ever in force, so there is nothing to retain */
const unpublished = computed(() => doc.value?.status === 'draft' && !doc.value.version)
const canDeleteDraft = computed(() => unpublished.value && (manage.value || (!!draft.value && draft.value.proposedBy?.id === me.value?.id)))

async function restore() {
  const r = await sopee.restoreDocument(doc.value!.id)
  notify(r.error ?? `${doc.value!.number} restored and in force again`)
}
async function remove() {
  const d = doc.value!
  const r = await sopee.deleteDocument(d.id)
  if (r.error) return notify(r.error)
  notify(`${d.number} deleted`)
  await navigateTo(unpublished.value ? '/library?view=drafts' : '/library?view=archived')
}

const exporting = ref<string | null>(null)
async function exportAs(format: 'pdf' | 'docx' | 'md', version?: number) {
  const d = doc.value!
  exporting.value = format
  try {
    await downloadFile(`/api/documents/${d.id}/export?orgId=${sopee.orgId.value}&format=${format}${version ? `&version=${version}` : ''}`)
  } catch (e) {
    notify(apiError(e, 'Could not export the document.'))
  } finally {
    exporting.value = null
  }
}

const typeLabel = computed(() => (doc.value ? DOC_TYPES[doc.value.docType]?.label : undefined) ?? 'Document')
const headingClass = (depth: number) => (depth >= 3 ? 'text-[24px]/[1.3]' : 'text-[30px]/[1.3]')
const sectionGap = (depth: number) => (depth >= 3 ? 'mt-7' : 'mt-10')
</script>

<template>
  <div v-if="doc" class="flex min-h-full min-w-0">
    <DefineSend v-slot="{ flat }">
      <LibrarySendTray
        :flat="flat" v-model:title="ed.form.title" v-model:change-type="ed.form.changeType" v-model:rationale="ed.form.rationale" v-model:effective-on="ed.form.effectiveOn"
        :first="ed.first" :with-approvers="ed.withApprovers" :example="ed.first ? `First version of ${doc.title}` : ed.scope != null ? `e.g. A new step in ${ed.labelOf(ed.scope)}` : undefined"
        :problems="ed.problems" :tried="ed.tried" :error="ed.actionError" :unfilled="ed.unfilled" :preview="ed.preview" :ownerless="!doc.owner" @submit="ed.send()"
      />
    </DefineSend>
    <UiPageHeader v-if="!reading">
      <template v-if="ed.editing" #actions>
        <span
          v-if="ed.onServer" class="flex items-center gap-1.5 text-[12px] text-ink-4 max-sm:sr-only" role="status" aria-live="polite"
          :class="ed.saveState === 'error' && '!text-bad'" :title="ed.saveState === 'error' ? ed.saveError : undefined"
        >
          <LoaderCircle v-if="ed.saveState === 'saving'" class="size-3.5 animate-spin" aria-hidden="true" />
          <CloudOff v-else-if="ed.saveState === 'error'" class="size-3.5" aria-hidden="true" />
          <CloudCheck v-else class="size-3.5" aria-hidden="true" />
          {{ SAVE_LABEL[ed.saveState] }}
        </span>
        <UiButton v-if="ed.canDiscard && !ed.loading" variant="ghost" @click="discardOpen = true"><Trash2 aria-hidden="true" /> Discard</UiButton>
        <UiButton v-if="!ed.withApprovers" variant="ghost" :title="ed.onServer ? 'Your draft is saved. Pick it up again with Continue editing.' : undefined" @click="cancel">{{ ed.onServer ? 'Close' : 'Cancel' }}</UiButton>
        <UiButton v-if="ed.withApprovers" variant="primary" :disabled="ed.loading" @click="ed.send()"><PhCheckCircle :size="15" weight="fill" aria-hidden="true" /> Done editing</UiButton>
        <UiButton v-else variant="primary" :disabled="ed.loading || ed.sending || !!ed.openError" @click="ed.send()"><Send aria-hidden="true" /> {{ ed.sending ? 'Sending…' : 'Send for approval' }}</UiButton>
      </template>
      <template v-else #actions>
        <span class="mr-1 text-[13px] whitespace-nowrap text-ink-4 max-lg:hidden" :title="`Last changed ${shortDate(doc.updatedAt)}`">Edited {{ timeAgo(doc.updatedAt) }}</span>
        <UiButton :to="`/assistant?about=document:${doc.id}`" title="Ask the assistant about this document"><PhChatsCircle weight="fill" aria-hidden="true" /> <span class="max-sm:hidden">Ask</span></UiButton>
        <DropdownMenuRoot v-if="doc.version > 0">
          <DropdownMenuTrigger as-child>
            <UiButton :disabled="!!exporting"><Download aria-hidden="true" /> {{ exporting ? 'Exporting…' : 'Export' }} <ChevronDown class="!size-3.5" aria-hidden="true" /></UiButton>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-60 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem class="sp-menu-item" @select="exportAs('pdf')"><FileDown aria-hidden="true" /> PDF, controlled copy</DropdownMenuItem>
              <DropdownMenuItem class="sp-menu-item" @select="exportAs('docx')"><FileText aria-hidden="true" /> Word document</DropdownMenuItem>
              <DropdownMenuItem class="sp-menu-item" @select="exportAs('md')"><FileText aria-hidden="true" /> Markdown</DropdownMenuItem>
              <p class="px-2 pt-1.5 pb-1 text-[11.5px]/4 text-ink-4">Each copy carries the number, version and signatures, and is marked uncontrolled once printed.</p>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
        <template v-if="editable">
          <UiButton v-if="draft?.status === 'pending'" variant="primary" :to="`/review/${draft.ref}`"><Clock3 aria-hidden="true" /> In review</UiButton>
          <UiButton v-else variant="primary" @click="ed.start()"><PenLine aria-hidden="true" /> {{ draft ? 'Continue editing' : 'Edit' }}</UiButton>
        </template>
        <DropdownMenuRoot>
          <DropdownMenuTrigger class="sp-btn sp-btn-ghost sp-btn-icon" aria-label="More actions"><Ellipsis aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-52 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuCheckboxItem v-model="fullWidth" class="sp-menu-item">
                <MoveHorizontal aria-hidden="true" /> Full width
                <DropdownMenuItemIndicator class="ml-auto"><Check aria-hidden="true" /></DropdownMenuItemIndicator>
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem v-model="contentsOn" class="sp-menu-item">
                <TableOfContents aria-hidden="true" /> Table of contents
                <DropdownMenuItemIndicator class="ml-auto"><Check aria-hidden="true" /></DropdownMenuItemIndicator>
              </DropdownMenuCheckboxItem>
              <template v-if="live && manage">
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem class="sp-menu-item" @select="reviewOpen = true"><CalendarCheck aria-hidden="true" /> Record a review</DropdownMenuItem>
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem class="sp-menu-item" @select="archiveOpen = true"><Archive aria-hidden="true" /> Archive</DropdownMenuItem>
              </template>
              <template v-if="canDeleteDraft">
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem class="sp-menu-item !text-bad" @select="deleteOpen = true"><Trash2 aria-hidden="true" /> Delete draft</DropdownMenuItem>
              </template>
              <template v-if="doc.archived && isAdmin">
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem class="sp-menu-item" @select="restoreOpen = true"><ArchiveRestore aria-hidden="true" /> Restore</DropdownMenuItem>
                <DropdownMenuItem :disabled="!canDelete" class="sp-menu-item !text-bad data-[disabled]:!text-ink-5" @select="deleteOpen = true">
                  <Trash2 aria-hidden="true" /> {{ canDelete ? 'Delete' : `Kept until ${calendarDay(doc.archived.retainUntil)}` }}
                </DropdownMenuItem>
              </template>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </template>
    </UiPageHeader>

    <div ref="area" class="min-w-0 flex-1 pt-8 pb-[30vh] sm:pt-24">
      <div class="grid min-w-0" :class="fullWidth ? 'grid-cols-[min(96px,8vw)_minmax(0,1fr)_min(96px,8vw)]' : 'grid-cols-[minmax(min(96px,8vw),1fr)_minmax(0,720px)_minmax(min(96px,8vw),1fr)]'">
        <div class="col-start-2 row-start-1 flex min-w-0 flex-col gap-6">
          <header class="flex min-w-0 flex-col gap-4">
            <div class="group/title flow-root sm:flex sm:items-start sm:gap-4">
              <span v-if="canListen || (!ed.editing && !reading)" class="float-right mt-2.5 ml-4 flex items-center gap-1 max-sm:group-has-[textarea]/title:hidden sm:order-last sm:float-none sm:ml-0">
                <UiButton v-if="canListen" size="sm" variant="ghost" :disabled="listen.open.value" @click="listen.start()"><Headphones aria-hidden="true" /> <span class="max-sm:sr-only">{{ listen.open.value ? 'Listening' : 'Listen' }}</span></UiButton>
                <UiButton
                  v-if="!ed.editing && !reading" ref="detailsToggle" size="sm" variant="ghost" :class="detailsOpen && 'bg-surface-hover text-ink-1'"
                  :aria-expanded="detailsOpen" aria-controls="document-details" @click="detailsOpen = !detailsOpen"
                ><PhSidebarSimple mirrored aria-hidden="true" /> Details</UiButton>
              </span>
              <h1 ref="titleText" class="text-[40px]/[1.2] font-bold tracking-[-0.015em] text-pretty text-ink-1 sm:min-w-0 sm:flex-1">
                <UiInlineText variant="heading" :value="doc.title" :readonly="!inPlace" required :maxlength="200" label="Title" placeholder="Title" @save="(title) => saveProps({ title })" />
              </h1>
            </div>
            <dl class="flex min-w-0 gap-x-7 overflow-x-auto border-b-[0.5px] border-line-soft pb-4 text-[14px]/6">
              <div class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><Hash class="size-3.5" aria-hidden="true" /> Number</dt>
                <dd class="font-mono text-[13px]/6 text-ink-1">{{ doc.number }}</dd>
              </div>
              <div v-if="!reading" class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><CircleDashed class="size-3.5" aria-hidden="true" /> Status</dt>
                <dd class="flex h-6 items-center"><LibraryDocStatus :document="doc" /></dd>
              </div>
              <div class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><GitCommitHorizontal class="size-3.5" aria-hidden="true" /> Version</dt>
                <dd class="text-ink-1">
                  <span v-if="doc.versionLabel" class="font-mono text-[13px]" :title="`Version ${doc.versionLabel}, named for the day it was published`">{{ doc.versionLabel }}</span>
                  <span v-else class="text-ink-5">None yet</span>
                  <span v-if="headerNote && !reading" :class="latest !== inForce ? 'text-warn' : 'text-ink-4'"> · {{ headerNote.charAt(0).toLowerCase() + headerNote.slice(1) }}</span>
                </dd>
              </div>
              <div v-if="inForce && latest !== inForce && !reading" class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><CalendarCheck class="size-3.5" aria-hidden="true" /> In force until then</dt>
                <dd class="font-mono text-[13px]/6 text-ink-1">{{ inForce.label }}</dd>
              </div>
              <div v-if="!reading" class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><UserRound class="size-3.5" aria-hidden="true" /> Owner</dt>
                <dd v-if="inPlace">
                  <UiPicker :model-value="doc.owner ? [doc.owner.id] : []" :options="ownerOptions" single variant="property" label="Owner" empty-label="Nobody" placeholder="Find a person" @update:model-value="(v) => pick(v, doc!.owner?.id, chooseOwner)">
                    <template #value><UiAvatar v-if="doc.owner" :initials="initials(doc.owner.name)" :size="20" /><span class="truncate" :class="doc.owner ? 'text-ink-1' : 'text-ink-5'">{{ doc.owner?.name ?? 'Nobody' }}</span></template>
                  </UiPicker>
                </dd>
                <dd v-else-if="doc.owner" class="flex items-center gap-2 whitespace-nowrap text-ink-1"><UiAvatar :initials="initials(doc.owner.name)" :size="20" /> {{ doc.owner.name }}</dd>
                <dd v-else class="text-ink-5">Nobody</dd>
              </div>
              <div v-if="(doc.department || inPlace) && !reading" class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><Building2 class="size-3.5" aria-hidden="true" /> Department</dt>
                <dd v-if="inPlace" class="text-ink-1">
                  <TeamPicker
                    :model-value="doc.department ? [doc.department.id] : []" by="id" single variant="property" noun="department" label="Department" empty-label="None"
                    @update:model-value="(v) => pick(v, doc!.department?.id, (departmentId) => saveProps({ departmentId }))"
                  />
                </dd>
                <dd v-else class="whitespace-nowrap text-ink-1">{{ doc.department?.name }}</dd>
              </div>
              <div v-if="live && doc.nextReviewOn && !reading" class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><CalendarClock class="size-3.5" aria-hidden="true" /> Next review</dt>
                <dd v-if="inPlace">
                  <UiPicker
                    :model-value="[String(doc.reviewIntervalMonths)]" :options="reviewOptions" single variant="property" label="Review every"
                    @update:model-value="(v) => pick(v, String(doc!.reviewIntervalMonths), (m) => saveProps({ reviewIntervalMonths: Number(m) }))"
                  >
                    <template #value><span :class="reviewClass">{{ calendarDay(doc.nextReviewOn) }}</span></template>
                  </UiPicker>
                </dd>
                <dd v-else class="whitespace-nowrap" :class="reviewClass">{{ calendarDay(doc.nextReviewOn) }}</dd>
              </div>
              <div v-if="!hosted && !reading" class="flex shrink-0 flex-col gap-1">
                <dt class="flex items-center gap-1.5 text-[13px] text-ink-4"><Link2 class="size-3.5" aria-hidden="true" /> Lives in</dt>
                <dd class="whitespace-nowrap text-ink-1">{{ platformLabel[doc.platform] }}</dd>
              </div>
            </dl>
          </header>

          <template v-if="ed.editing">
            <div
              v-if="editNote" class="flex items-start gap-2.5 rounded-lg p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px]" role="status" aria-live="polite"
              :class="editNote.blue ? 'bg-accent-soft ring-accent-line' : 'bg-surface-well ring-line-soft'"
            >
              <PenLine class="mt-0.5 size-4 shrink-0" :class="editNote.blue ? 'text-accent-ink' : 'text-ink-4'" aria-hidden="true" />
              <p class="min-w-0 flex-1"><strong class="font-medium text-ink-1">{{ editNote.lead }}</strong> {{ editNote.text }}</p>
            </div>
            <div v-if="ed.withApprovers && draft" class="flex gap-2.5 rounded-lg bg-warn-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-warn/30" role="note">
              <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
              <div class="min-w-0">
                <p class="font-medium text-ink-1">This draft is with its approvers ({{ draft.ref }}).</p>
                <p>Your edits save to it as you type<template v-if="signedAlready.length">, and send it back to everyone who already signed ({{ signedAlready.map((a) => a.person.name).join(', ') }})</template>.</p>
                <ul v-if="changeNotes.length" class="mt-1.5 flex flex-col gap-1">
                  <li v-for="a in changeNotes" :key="a.person.id"><strong class="font-medium">{{ a.person.name }} asked for changes:</strong> {{ a.note }}</li>
                </ul>
              </div>
            </div>
            <UiCard class="-mx-6 min-w-0 overflow-visible sm:-mx-12">
              <div v-if="ed.openError" class="flex items-start gap-2 p-6 text-[13px] text-bad" role="alert"><CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {{ ed.openError }}</div>
              <div v-else-if="ed.loading" class="flex items-center gap-2 p-6 text-[13px] text-ink-4"><LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Opening the editor…</div>
              <LazyLibraryEditSurface v-else :key="ed.opened" v-model:scope="ed.scope" :markdown="ed.markdown" @change="ed.markdown = $event" />
            </UiCard>
            <p class="text-[12px]/5 text-ink-4">
              Use the toolbar, or type <kbd class="font-mono">/</kbd>, to add headings, steps, checklists, tables and callouts.
              Section and subsection headings split the document into sections: approvers see changes section by section, and Sopee matches decisions to them.
            </p>
          </template>

          <!-- what needs attention, most important first -->
          <template v-else>
            <div v-if="doc.archived" class="flex flex-wrap items-start gap-2.5 rounded-lg bg-surface-well p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-line-soft" role="note">
              <Archive class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <p class="min-w-0 flex-1">
                <strong class="font-medium text-ink-1">Archived {{ shortDate(doc.archived.at) }}</strong><template v-if="doc.archived.by"> by {{ doc.archived.by.name }}</template>: {{ doc.archived.reason }}.
                No longer in force. Kept until {{ calendarDay(doc.archived.retainUntil) }}.
              </p>
              <UiButton v-if="isAdmin" size="sm" @click="restoreOpen = true"><ArchiveRestore aria-hidden="true" /> Restore</UiButton>
            </div>
            <div v-else-if="doc.status === 'draft'" class="flex flex-wrap items-start gap-2.5 rounded-lg bg-surface-well p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-line-soft" role="note">
              <PenLine class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <p class="min-w-0 flex-1">
                <strong class="font-medium text-ink-1">Not published yet.</strong>
                <template v-if="draft?.status === 'pending'"> Its first version is with approvers. Viewers will see it once it’s approved.</template>
                <template v-else-if="draft?.status === 'changes_requested'"> Approvers asked for changes to its first version.</template>
                <template v-else> Only members who can edit see it until its first version is approved.</template>
              </p>
              <UiButton v-if="draft && draft.status === 'draft' && editable" size="sm" @click="ed.start()">Continue editing</UiButton>
              <UiButton v-else-if="draft" size="sm" :to="`/review/${draft.ref}`">Open {{ draft.ref }}</UiButton>
            </div>
            <div v-if="trainingStep" class="flex flex-wrap items-center gap-2.5 rounded-lg bg-accent-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-accent-line" role="note" data-testid="training-banner">
              <GraduationCap class="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
              <p class="min-w-0 flex-1">
                <strong class="font-medium text-ink-1">Part of your training, <NuxtLink :to="`/training/${trainingStep.training.id}`" class="underline-offset-2 hover:underline">{{ trainingStep.training.title }}</NuxtLink>.</strong>
                <template v-if="trainingStep.step.doneAt"> You’ve read it<template v-if="trainingStep.quiz"> and passed its quiz</template>.</template>
                <template v-else-if="trainingStep.step.readAt && trainingStep.quiz"> You’ve read it. Pass its quiz to finish it.</template>
                <template v-else> Read it to the end, then confirm you’ve read version <span class="font-mono text-[12px]">{{ doc.versionLabel }}</span><template v-if="trainingStep.quiz"> and take its quiz</template>.</template>
              </p>
              <UiButton v-if="lastRead != null && !trainingStep.step.readAt" size="sm" :aria-expanded="changedOpen" aria-controls="what-changed" @click="toggleChanged">What changed</UiButton>
            </div>
            <div v-else-if="ackNeeded" class="flex flex-wrap items-center gap-2.5 rounded-lg bg-accent-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-accent-line" role="note">
              <BookCheck class="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
              <p class="min-w-0 flex-1"><strong class="font-medium text-ink-1">Please read this {{ typeLabel.toLowerCase() }} to the end</strong> and confirm you’ve read version <span class="font-mono text-[12px]">{{ doc.versionLabel }}</span>.</p>
              <UiButton v-if="lastRead != null" size="sm" :aria-expanded="changedOpen" aria-controls="what-changed" @click="toggleChanged">What changed</UiButton>
            </div>
            <section v-if="changedOpen && lastRead != null" id="what-changed" class="flex flex-col gap-2" aria-label="What changed" data-testid="what-changed">
              <p class="text-[12.5px]/5 text-ink-3">
                <strong class="font-medium text-ink-1">What changed since version <span class="font-mono text-[12px]">{{ labelOf(lastRead) }}</span>, which you read.</strong>
                {{ changedNote }}
              </p>
              <UiDiff v-if="changed" :before="changed.before" :after="changed.after" :label="`What changed in ${doc.number}`" class="max-h-96" />
              <p v-else-if="changedFailed" role="alert" class="flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
                Couldn’t load what changed. <UiButton size="sm" @click="loadChanged">Try again</UiButton>
              </p>
              <UiSkeleton v-else shape="lines" :count="4" label="Loading what changed…" />
            </section>
            <div v-if="review === 'overdue' || review === 'due_soon'" class="flex flex-wrap items-center gap-2.5 rounded-lg p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px]" :class="review === 'overdue' ? 'bg-bad-soft ring-bad/25' : 'bg-warn-soft ring-warn/25'" role="note">
              <TriangleAlert class="size-4 shrink-0" :class="review === 'overdue' ? 'text-bad' : 'text-warn'" aria-hidden="true" />
              <p class="min-w-0 flex-1">
                <strong class="font-medium text-ink-1">{{ review === 'overdue' ? 'Review overdue' : 'Review due soon' }}.</strong>
                {{ doc.owner?.name ?? 'The owner' }} {{ review === 'overdue' ? 'should have' : 'should' }} confirmed it’s still current by {{ calendarDay(doc.nextReviewOn!) }}.
              </p>
              <UiButton v-if="manage" size="sm" @click="reviewOpen = true"><CalendarCheck aria-hidden="true" /> Review now</UiButton>
            </div>
            <NuxtLink
              v-if="live && draft && !reading" :to="draft.status === 'draft' && editable ? { query: { edit: '1' } } : `/review/${draft.ref}`"
              class="flex items-center gap-2.5 rounded-lg bg-surface-well p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-line-soft hover:bg-surface-hover"
            >
              <PenLine class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <strong class="font-medium text-ink-1">A new version is {{ draft.status === 'draft' ? 'being written' : draft.status === 'changes_requested' ? 'back with its author' : 'with approvers' }}</strong>
                ({{ draft.ref }}{{ draft.proposedBy ? `, ${draft.proposedBy.name}` : '' }}). This version stays in force until it’s approved.
              </span>
              <ArrowRight class="size-4 text-ink-4" aria-hidden="true" />
            </NuxtLink>

            <!-- Never published: show the draft so editors can read what's coming -->
            <article v-if="!doc.sections.length && draft">
              <p class="sp-label mb-3">Draft</p>
              <div class="sp-prose sp-doc" v-html="renderMarkdown(draft.after)" />
            </article>
            <article v-else-if="doc.sections.length" ref="bodyText" class="isolate">
              <section
                v-for="(s, i) in doc.sections" :key="s.id" :id="`s-${s.number}`"
                class="group relative scroll-mt-28 before:pointer-events-none before:absolute before:-inset-x-[18px] before:-inset-y-3.5 before:-z-10 before:rounded-xl before:bg-surface-well before:opacity-0 before:transition-opacity has-[[data-edit-section]:hover]:before:opacity-100"
                :class="i > 0 && sectionGap(s.depth ?? 2)"
              >
                <div v-if="s.heading && (s.depth ?? 2) > 0" class="flex items-center justify-between gap-4" :class="(s.depth ?? 2) >= 3 ? 'mb-3' : 'mb-4'">
                  <h2 class="min-w-0 font-semibold tracking-[-0.01em] text-pretty text-ink-1" :class="headingClass(s.depth ?? 2)"><span v-if="s.number" class="mr-3 font-normal text-ink-5 tabular-nums" data-listen-skip>{{ s.number }}</span>{{ s.heading }}</h2>
                  <span class="flex shrink-0 items-center gap-2" data-listen-skip>
                    <UiButton
                      v-if="editable && live && !draft" data-edit-section size="sm" class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      :aria-label="`Edit ${s.heading}`" @click="ed.start(i)"
                    ><PenLine aria-hidden="true" /> Edit this section</UiButton>
                    <NuxtLink v-if="pendingBySection.get(s.id) && !reading" :to="`/review/${pendingBySection.get(s.id)!.ref}`" :title="`${pendingBySection.get(s.id)!.ref}: a change to this section that isn’t published yet`">
                      <UiStatusPill :status="pendingBySection.get(s.id)!.status" />
                    </NuxtLink>
                  </span>
                </div>
                <div class="sp-prose sp-doc" v-html="renderMarkdown(s.body)" />
              </section>
            </article>
            <UiEmpty v-else title="Nothing here yet" body="This document has no text." />
            <!-- Confirming waits at the end, so it comes after the reading -->
            <div v-if="doc.sections.length && (trainingStep || ackNeeded)" class="flex flex-wrap items-center gap-2.5 rounded-lg bg-accent-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-accent-line" data-testid="read-confirm">
              <component :is="trainingStep ? GraduationCap : BookCheck" class="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
              <template v-if="trainingStep?.step.doneAt">
                <p class="min-w-0 flex-1" aria-live="polite">
                  <strong class="font-medium text-ink-1">You’ve read this.</strong>
                  {{ trainingStep.done }} of {{ trainingStep.total }} done in <NuxtLink :to="`/training/${trainingStep.training.id}`" class="underline-offset-2 hover:underline">{{ trainingStep.training.title }}</NuxtLink>.
                </p>
                <UiButton v-if="trainingStep.next" size="sm" variant="primary" :to="`/training/${trainingStep.training.id}/${trainingStep.next.document.number}`">Next: {{ trainingStep.next.document.number }}</UiButton>
                <UiButton v-else size="sm" :to="`/training/${trainingStep.training.id}`">Back to the training</UiButton>
              </template>
              <template v-else-if="trainingStep?.step.readAt && trainingStep.quiz">
                <p class="min-w-0 flex-1" aria-live="polite">
                  <strong class="font-medium text-ink-1">You’ve read this.</strong>
                  Now its quiz: {{ trainingStep.quiz.drawCount ?? trainingStep.quiz.ready }} {{ (trainingStep.quiz.drawCount ?? trainingStep.quiz.ready) === 1 ? 'question' : 'questions' }}, pass with {{ trainingStep.quiz.passMark }}%.
                </p>
                <UiButton size="sm" variant="primary" :to="`/training/${trainingStep.training.id}/${doc.number}/quiz`">Take the quiz</UiButton>
              </template>
              <template v-else>
                <p class="min-w-0 flex-1"><strong class="font-medium text-ink-1">That’s the end of {{ doc.number }}.</strong> Confirm you’ve read version <span class="font-mono text-[12px]">{{ doc.versionLabel }}</span>.</p>
                <UiButton size="sm" variant="primary" :disabled="acking" @click="acknowledge">{{ acking ? 'Recording…' : 'I’ve read it' }}</UiButton>
              </template>
            </div>
          </template>
          <ReuseSend v-if="ed.editing && !ed.openError && !wide" />
        </div>
        <nav v-if="contentsShown" class="col-start-3 row-start-1 justify-self-end" aria-label="Contents">
          <div class="group sticky top-[110px] mt-3.5 w-14">
            <div class="flex flex-col items-end pr-5" aria-hidden="true">
              <span v-for="s in outline" :key="s.id" class="flex h-3.5 items-center"><span class="h-0.5 w-4 rounded-[2px]" :class="inView === s.id ? 'bg-ink-2' : 'bg-line-strong'" /></span>
            </div>
            <div
              class="pointer-events-none absolute -top-[18px] right-2.5 max-h-[calc(100dvh-180px)] w-[232px] overflow-y-auto rounded-[14px] bg-surface-card p-3 opacity-0 shadow-pop ring-[0.5px] ring-line-card transition-opacity duration-150
                group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
            >
              <a
                v-for="s in outline" :key="s.id" :href="`#${s.id}`" :aria-current="inView === s.id ? 'location' : undefined"
                class="flex h-[25px] items-center rounded-[6px] px-1 text-[13px]/[1.3] hover:bg-surface-hover" :class="[inView === s.id ? 'text-accent-ink' : 'text-ink-4 hover:text-ink-1', s.depth >= 3 && 'pl-4']"
                @click.prevent="go(s.id)"
              ><span class="truncate">{{ s.label }}</span></a>
            </div>
          </div>
        </nav>
      </div>
    </div>

    <UiSidePanel v-if="ed.editing" :open="!ed.openError" :aria-label="ed.withApprovers ? 'The change' : 'Send for approval'">
      <ReuseSend flat />
    </UiSidePanel>
    <UiSidePanel v-else-if="!reading" id="document-details" v-model:open="detailsOpen" title="Details" :icon="PhInfo">
      <UiTray flat :icon="PhSlidersHorizontal" title="Document control">
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-4 py-3 text-[12.5px]">
          <dt class="text-ink-4">Number</dt><dd class="font-mono text-[12px] text-ink-1">{{ doc.number }}</dd>
          <dt class="text-ink-4">Type</dt>
          <dd v-if="inPlace" class="min-w-0 text-ink-1">
            <UiPicker :model-value="[doc.docType]" :options="DOC_TYPE_OPTIONS" single variant="property" label="Type" @update:model-value="(v) => pick(v, doc!.docType, (docType) => saveProps({ docType }))" />
          </dd>
          <dd v-else class="text-ink-1">{{ typeLabel }}</dd>
          <dt class="text-ink-4">Department</dt>
          <dd v-if="inPlace" class="min-w-0 text-ink-1">
            <TeamPicker
              :model-value="doc.department ? [doc.department.id] : []" by="id" single variant="property" noun="department" label="Department" empty-label="None"
              @update:model-value="(v) => pick(v, doc!.department?.id, (departmentId) => saveProps({ departmentId }))"
            />
          </dd>
          <dd v-else class="truncate text-ink-1">{{ doc.department?.name ?? 'None' }}</dd>
          <dt class="text-ink-4">Owner</dt>
          <dd v-if="inPlace" class="min-w-0 text-ink-1">
            <UiPicker :model-value="doc.owner ? [doc.owner.id] : []" :options="ownerOptions" single variant="property" label="Owner" empty-label="Nobody" placeholder="Find a person" @update:model-value="(v) => pick(v, doc!.owner?.id, chooseOwner)">
              <template #value><span class="truncate" :class="!doc.owner && 'text-ink-5'">{{ doc.owner?.name ?? 'Nobody' }}</span></template>
            </UiPicker>
          </dd>
          <dd v-else class="truncate text-ink-1">{{ doc.owner?.name ?? 'Nobody' }}</dd>
          <template v-if="inForce"><dt class="text-ink-4">In force</dt><dd class="text-ink-1"><span class="font-mono text-[12px]">{{ inForce.label }}</span> since {{ calendarDay(inForce.effectiveOn) }}</dd></template>
          <dt class="text-ink-4">Review</dt>
          <dd v-if="inPlace" class="min-w-0 text-ink-1">
            <UiPicker
              :model-value="[String(doc.reviewIntervalMonths)]" :options="reviewOptions" single variant="property" label="Review every"
              @update:model-value="(v) => pick(v, String(doc!.reviewIntervalMonths), (m) => saveProps({ reviewIntervalMonths: Number(m) }))"
            >
              <template #value><span class="truncate">{{ intervalLabel(doc.reviewIntervalMonths) }}<template v-if="live && doc.nextReviewOn">, next <span :class="review === 'overdue' ? 'text-bad' : review === 'due_soon' ? 'text-warn' : ''">{{ calendarDay(doc.nextReviewOn) }}</span></template></span></template>
            </UiPicker>
          </dd>
          <dd v-else class="text-ink-1">
            {{ intervalLabel(doc.reviewIntervalMonths) }}<template v-if="live && doc.nextReviewOn">, next <span :class="review === 'overdue' ? 'text-bad' : review === 'due_soon' ? 'text-warn' : ''">{{ calendarDay(doc.nextReviewOn) }}</span></template>
          </dd>
          <dt class="text-ink-4">Read receipt</dt>
          <dd v-if="inPlace" class="min-w-0 text-ink-1">
            <UiPicker
              :model-value="[doc.requiresAcknowledgment ? 'on' : 'off']" :options="ackOptions" single variant="property" label="Read receipt"
              @update:model-value="(v) => pick(v, doc!.requiresAcknowledgment ? 'on' : 'off', (a) => saveProps({ requiresAcknowledgment: a === 'on' }))"
            />
          </dd>
          <dd v-else class="text-ink-1">{{ doc.requiresAcknowledgment ? 'Required' : 'Not required' }}</dd>
          <template v-if="doc.sections.length"><dt class="text-ink-4">Sections</dt><dd class="text-ink-1">{{ doc.sections.length }} indexed for matching</dd></template>
          <template v-if="doc.archived"><dt class="text-ink-4">Kept until</dt><dd class="text-ink-1">{{ calendarDay(doc.archived.retainUntil) }}</dd></template>
        </dl>
      </UiTray>

      <UiTray v-if="acked" flat :icon="PhUsersThree" title="Read receipts" :meta="`${acked.done.length} of ${acked.total}`">
        <div class="px-4 py-3">
          <UiMeter :value="acked.total ? acked.done.length / acked.total : 0" :label="`${acked.done.length} of ${acked.total} have read ${doc.versionLabel}`" />
          <p class="mt-2 text-[12px] text-ink-4">
            Version <span class="font-mono">{{ doc.versionLabel }}</span>.
            <template v-if="acked.waiting.length">Waiting on {{ acked.waiting.slice(0, showAllAcks ? undefined : 4).map((m) => m.name).join(', ') }}<template v-if="!showAllAcks && acked.waiting.length > 4"> and {{ acked.waiting.length - 4 }} more</template>.</template>
            <template v-else>Everyone has read it.</template>
          </p>
          <ul v-if="showAllAcks && acked.done.length" class="mt-2 flex flex-col gap-1 text-[12px] text-ink-3">
            <li v-for="a in acked.done" :key="`${a.userId}`">{{ a.signedName }} · {{ shortDate(a.at) }}</li>
          </ul>
          <UiButton v-if="acked.waiting.length > 4 || acked.done.length" size="sm" variant="ghost" class="-ml-2 mt-1" :aria-expanded="showAllAcks" @click="showAllAcks = !showAllAcks">{{ showAllAcks ? 'Show less' : 'Show everyone' }}</UiButton>
        </div>
      </UiTray>

      <UiTray flat :icon="PhGitPullRequest" title="Pending changes" :meta="pending.length ? `${pending.length} open` : 'None'">
        <NuxtLink
          v-for="r in pending" :key="r.id" :to="r.kind === 'document' && r.status === 'draft' && editable ? { query: { edit: '1' } } : `/review/${r.ref}`"
          class="sp-card-row flex items-center gap-3 hover:bg-surface-hover"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] font-medium text-ink-1">{{ r.title || (r.kind === 'document' ? 'New version' : 'Untitled change') }}</p>
            <p class="text-[12px] text-ink-4">{{ r.ref }} · {{ r.kind === 'document' ? 'Whole document' : 'One section' }} · {{ timeAgo(r.createdAt) }}</p>
          </div>
          <UiStatusPill :status="r.status" />
        </NuxtLink>
        <p v-if="!pending.length" class="px-4 py-3 text-[12.5px] text-ink-4">Nothing is waiting. Changes show up here until they’re published.</p>
      </UiTray>

      <UiTray flat :icon="PhClockCounterClockwise" title="Version history" :meta="versions.length ? `${versions.length} ${versions.length === 1 ? 'version' : 'versions'}` : undefined">
        <ol v-if="history.length" class="px-4 py-3">
          <li v-for="v in history" :key="v.version" class="group/v flex gap-3 py-1.5 text-[13px]">
            <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="v === inForce && !doc.archived ? 'bg-ok' : v === latest && !doc.archived ? 'bg-warn' : 'bg-line-strong'" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span class="font-mono text-[12px] text-ink-1">{{ v.label }}</span>
                <template v-if="!doc.archived">
                  <span v-if="v === inForce" class="text-[12px] text-ok">{{ v === latest ? 'Current' : 'In force' }}</span>
                  <span v-else-if="v === latest" class="text-[12px] text-warn">Not in force yet</span>
                </template>
                <span v-if="v.changeType === 'policy'" class="rounded-[5px] bg-surface-chip px-1.5 text-[11px]/[18px] font-medium text-ink-2">Policy change</span>
                <button
                  type="button" class="ml-auto text-ink-4 opacity-0 group-hover/v:opacity-100 hover:text-ink-1 focus-visible:opacity-100"
                  :aria-label="`Download version ${v.label} as PDF`" :title="`Download ${v.label} as PDF`" @click="exportAs('pdf', v.version)"
                ><Download class="size-3.5" aria-hidden="true" /></button>
              </span>
              <span class="block truncate text-[12px] text-ink-3">
                <NuxtLink v-if="revisionOf(v.revisionId)" :to="`/review/${revisionOf(v.revisionId)!.ref}`" class="hover:text-ink-1 hover:underline">{{ v.summary || revisionOf(v.revisionId)!.ref }}</NuxtLink>
                <template v-else>{{ v.summary || 'Imported' }}</template>{{ v.createdBy ? ` · ${v.createdBy.name}` : '' }}
              </span>
              <span v-for="(a, k) in signaturesOf(v)" :key="k" class="flex items-center gap-1 text-[11.5px] text-ink-4">
                <PhSealCheck :size="12" weight="fill" class="shrink-0" :class="a.meaning === 'approval' ? 'text-ok' : 'text-ink-5'" aria-hidden="true" />
                {{ SIGNATURE_MEANING[a.meaning ?? 'review'] }} by {{ a.signedName }}<template v-if="a.actedAt"> · {{ shortDate(a.actedAt) }}</template>
              </span>
              <span v-if="versionNote(v)" class="block text-[12px] text-ink-4">{{ versionNote(v) }}</span>
            </span>
          </li>
        </ol>
        <p v-else class="px-4 py-3 text-[12.5px] text-ink-4">No versions yet. The first is published when it’s approved.</p>
        <div v-if="versions.length > HISTORY_SHOWN" class="sp-card-foot !py-2">
          <UiButton size="sm" variant="ghost" class="-ml-2" :aria-expanded="showAllVersions" @click="showAllVersions = !showAllVersions">
            {{ showAllVersions ? 'Show fewer' : `Show all ${versions.length} versions` }}
          </UiButton>
        </div>
      </UiTray>

      <UiTray v-if="live || doc.reviews.length" flat :icon="PhSealCheck" title="Reviews" :meta="doc.reviews.length ? `Last ${shortDate(doc.reviews[0]!.at)}` : 'None yet'">
        <template v-if="manage && live" #actions><UiButton size="sm" variant="ghost" @click="reviewOpen = true">Record</UiButton></template>
        <ol v-if="doc.reviews.length" class="flex flex-col gap-2 px-4 py-3">
          <li v-for="r in doc.reviews.slice(0, 5)" :key="r.id" class="text-[12.5px]">
            <p class="text-ink-1">
              <span :class="r.outcome === 'current' ? 'text-ok' : 'text-warn'">{{ r.outcome === 'current' ? 'Still current' : 'Needs revising' }}</span>
              · {{ r.signedName }} · {{ shortDate(r.at) }}
            </p>
            <p v-if="r.note" class="text-[12px]/5 text-ink-3">{{ r.note }}</p>
          </li>
        </ol>
        <p v-else class="px-4 py-3 text-[12.5px] text-ink-4">
          {{ doc.owner?.name ?? 'The owner' }} confirms it’s still current {{ intervalLabel(doc.reviewIntervalMonths).toLowerCase() }}<template v-if="doc.nextReviewOn">, next by {{ calendarDay(doc.nextReviewOn) }}</template>.
        </p>
      </UiTray>

      <UiTray v-if="doc.sections.length && !contentsShown" flat :icon="PhListNumbers" title="Sections">
        <nav class="px-2 py-2" aria-label="Sections">
          <a
            v-for="s in doc.sections.filter((x) => x.heading)" :key="s.id" :href="`#s-${s.number}`"
            class="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-ink-3 hover:bg-surface-hover hover:text-ink-1"
            @click.prevent="go(`s-${s.number}`)"
          >
            <span class="w-8 shrink-0 font-mono text-[11px] text-ink-5">{{ s.number }}</span>
            <span class="truncate">{{ s.heading }}</span>
          </a>
        </nav>
      </UiTray>
    </UiSidePanel>

    <UiConfirmDialog
      v-model:open="cancelOpen" danger title="Throw away your edits?" confirm-label="Throw away"
      description="Nothing has been sent, so the document stays as it is." @confirm="ed.stop()"
    />
    <UiConfirmDialog
      v-model:open="discardOpen" danger
      :title="ed.first ? 'Delete this draft document?' : 'Discard this draft?'"
      :description="ed.first ? `${doc.number} was never published, so discarding its draft deletes the document. This can’t be undone.` : 'Your edits are thrown away. The current version stays in force.'"
      :confirm-label="ed.first ? 'Delete document' : 'Discard draft'" @confirm="ed.discard()"
    />
    <UiConfirmDialog
      v-model:open="handOver.open" :title="`Make ${handOver.name} the owner?`" confirm-label="Make owner"
      description="Only a document’s owner or an admin can change its properties, archive it or record a review. You won’t be able to change this one after this."
      @confirm="saveProps({ ownerId: handOver.id })"
    />
    <LibraryReviewDialog v-if="live" v-model:open="reviewOpen" :document="doc" />
    <LibraryArchiveDialog v-if="live" v-model:open="archiveOpen" :document="doc" />
    <UiConfirmDialog
      v-model:open="restoreOpen" :title="`Restore ${doc.number}?`" confirm-label="Restore"
      :description="`Version ${doc.versionLabel ?? 'none'} is in force again and viewers see it again. Its review date stays as it was, so a review may be due straight away.`"
      @confirm="restore"
    />
    <UiConfirmDialog
      v-model:open="deleteOpen" danger :title="`Delete ${doc.number} for good?`" confirm-label="Delete document"
      :description="unpublished
        ? `It was never published, so nothing needs to be kept.${draft?.status === 'pending' ? ' Its approval request is withdrawn.' : ''} The audit log keeps a record that it existed. This can’t be undone.`
        : 'Its retention period is over. Every version, review and read receipt is deleted. The audit log keeps a record that it existed. This can’t be undone.'"
      @confirm="remove"
    />
    <LibraryListenPlayer v-if="listen.open.value" :listen="listen" />
  </div>
</template>
