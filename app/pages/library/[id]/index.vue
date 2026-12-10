<script setup lang="ts">
import { PhChatsCircle, PhClockCounterClockwise, PhGitPullRequest, PhListNumbers, PhSealCheck, PhSlidersHorizontal, PhUsersThree } from '@phosphor-icons/vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import {
  Archive, ArchiveRestore, ArrowRight, BookCheck, CalendarCheck, ChevronDown, Clock3, Download, Ellipsis, FileDown, FilePen, FileText, PenLine, SlidersHorizontal, Trash2, TriangleAlert,
} from 'lucide-vue-next'
import { DOC_TYPES, SIGNATURE_MEANING, intervalLabel, isUnpublishedChange, reviewState } from '#shared/library'
import type { DocVersion } from '#shared/types/sopee'

const { timeAgo, calendarDay, shortDate, today } = useFormat()
const route = useRoute()
const sopee = useSopee()
const { documentById, revisions, me, members, isAdmin } = sopee
const { notify } = useToast()

const doc = computed(() => documentById(String(route.params.id)))
if (!doc.value) throw createError({ statusCode: 404, statusMessage: 'Document not found', fatal: true })

definePageMeta({
  crumbs: ({ params, sopee }) => {
    const d = sopee.documentById(String(params.id))
    return [{ label: 'Library', to: d?.archived ? '/library?view=archived' : '/library' }, { label: d ? `${d.number} ${d.title}` : 'Document' }]
  },
})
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
const review = computed(() => (live.value ? reviewState(doc.value!.nextReviewOn, today()) : null))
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
  acking.value = false
  notify(r.error ?? `Thanks. Your acknowledgment of ${doc.value.versionLabel} is recorded`)
}

// ── actions ───────────────────────────────────────────────────────────────────────────────
const proposing = ref(false)
const proposeSection = ref<string | null>(null)
function propose(sectionId: string | null = null) {
  proposeSection.value = sectionId
  proposing.value = true
}
const propertiesOpen = ref(false)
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
const headingClass = (depth: number) => (depth >= 3 ? 'text-[14px]/6' : 'text-[15px]/6')
</script>

<template>
  <div v-if="doc" class="mx-auto grid w-full max-w-[1320px] min-w-0 gap-6 px-4 pt-7 pb-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_320px]">
    <UiPageHeader>
      <template #actions>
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
        <UiButton v-if="canEdit && live && hosted && !draft" @click="propose()"><FilePen aria-hidden="true" /> Propose a change</UiButton>
        <template v-if="canEdit && hosted && !doc.archived">
          <UiButton v-if="draft?.status === 'pending'" variant="primary" :to="`/review/${draft.ref}`"><Clock3 aria-hidden="true" /> In review</UiButton>
          <UiButton v-else-if="draft" variant="primary" :to="`/library/${doc.id}/edit`"><PenLine aria-hidden="true" /> Continue editing</UiButton>
          <UiButton v-else variant="primary" :to="`/library/${doc.id}/edit`"><PenLine aria-hidden="true" /> New version</UiButton>
        </template>
        <DropdownMenuRoot v-if="canEdit">
          <DropdownMenuTrigger class="sp-btn sp-btn-ghost sp-btn-icon" aria-label="More actions"><Ellipsis aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-52 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem class="sp-menu-item" @select="propertiesOpen = true"><SlidersHorizontal aria-hidden="true" /> Properties</DropdownMenuItem>
              <DropdownMenuItem v-if="live && manage" class="sp-menu-item" @select="reviewOpen = true"><CalendarCheck aria-hidden="true" /> Record a review</DropdownMenuItem>
              <template v-if="live && manage">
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

    <div class="flex min-w-0 flex-col gap-4">
      <header class="flex min-w-0 flex-col gap-1">
        <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span class="font-mono text-[13px] text-ink-4">{{ doc.number }}</span>
          <h1 class="min-w-0 truncate text-[20px]/7 font-medium tracking-[-0.015em] text-ink-1">{{ doc.title }}</h1>
          <UiPill v-if="doc.versionLabel" class="font-mono" :title="`Version ${doc.versionLabel}, named for the day it was published`">{{ doc.versionLabel }}</UiPill>
          <LibraryDocStatus :document="doc" />
        </div>
        <p class="text-[13px]/5 tracking-[-0.005em] text-ink-3">
          {{ typeLabel }}<template v-if="doc.department"> · {{ doc.department.name }}</template> · owned by {{ doc.owner?.name ?? 'nobody' }}
          <template v-if="!hosted"> · from {{ platformLabel[doc.platform] }}</template> · updated {{ timeAgo(doc.updatedAt) }}
          <template v-if="headerNote">
            · <span :class="latest !== inForce && 'text-warn'">{{ headerNote.charAt(0).toLowerCase() + headerNote.slice(1) }}</span>
            <template v-if="latest !== inForce && inForce">; <span class="font-mono text-[12px]">{{ inForce.label }}</span> applies until then</template>
          </template>
        </p>
      </header>

      <!-- what needs attention, most important first -->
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
        <UiButton v-if="draft" size="sm" :to="draft.status === 'draft' || !canEdit ? `/library/${doc.id}/edit` : `/review/${draft.ref}`">{{ draft.status === 'draft' ? 'Continue editing' : `Open ${draft.ref}` }}</UiButton>
      </div>
      <div v-if="ackNeeded" class="flex flex-wrap items-center gap-2.5 rounded-lg bg-accent-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-accent-line" role="note">
        <BookCheck class="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
        <p class="min-w-0 flex-1"><strong class="font-medium text-ink-1">Please read this {{ typeLabel.toLowerCase() }}</strong> and confirm you’ve read version <span class="font-mono text-[12px]">{{ doc.versionLabel }}</span>.</p>
        <UiButton size="sm" variant="primary" :disabled="acking" @click="acknowledge">{{ acking ? 'Recording…' : 'I’ve read it' }}</UiButton>
      </div>
      <div v-if="review === 'overdue' || review === 'due_soon'" class="flex flex-wrap items-center gap-2.5 rounded-lg p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px]" :class="review === 'overdue' ? 'bg-bad-soft ring-bad/25' : 'bg-warn-soft ring-warn/25'" role="note">
        <TriangleAlert class="size-4 shrink-0" :class="review === 'overdue' ? 'text-bad' : 'text-warn'" aria-hidden="true" />
        <p class="min-w-0 flex-1">
          <strong class="font-medium text-ink-1">{{ review === 'overdue' ? 'Review overdue' : 'Review due soon' }}.</strong>
          {{ doc.owner?.name ?? 'The owner' }} {{ review === 'overdue' ? 'should have' : 'should' }} confirmed it’s still current {{ review === 'overdue' ? 'by' : 'by' }} {{ calendarDay(doc.nextReviewOn!) }}.
        </p>
        <UiButton v-if="manage" size="sm" @click="reviewOpen = true"><CalendarCheck aria-hidden="true" /> Review now</UiButton>
      </div>
      <NuxtLink
        v-if="live && draft" :to="draft.status === 'draft' ? `/library/${doc.id}/edit` : `/review/${draft.ref}`"
        class="flex items-center gap-2.5 rounded-lg bg-surface-well p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-line-soft hover:bg-surface-hover"
      >
        <PenLine class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          <strong class="font-medium text-ink-1">A new version is {{ draft.status === 'draft' ? 'being written' : draft.status === 'changes_requested' ? 'back with its author' : 'with approvers' }}</strong>
          ({{ draft.ref }}{{ draft.proposedBy ? `, ${draft.proposedBy.name}` : '' }}). This version stays in force until it’s approved.
        </span>
        <ArrowRight class="size-4 text-ink-4" aria-hidden="true" />
      </NuxtLink>

      <UiCard>
        <!-- Never published: show the draft so editors can read what's coming -->
        <article v-if="!doc.sections.length && draft" class="px-6 py-5">
          <p class="sp-label mb-3">Draft</p>
          <div class="sp-prose" v-html="renderMarkdown(draft.after)" />
        </article>
        <article v-else-if="doc.sections.length" class="px-6 py-5">
          <section
            v-for="s in doc.sections" :key="s.id" :id="`s-${s.number}`"
            class="group border-b-[0.5px] border-line-soft py-5 first:pt-0 last:border-0 last:pb-0" :class="(s.depth ?? 2) >= 3 && 'pl-4'"
          >
            <div v-if="s.heading" class="flex items-start justify-between gap-4">
              <h2 class="font-medium tracking-[-0.01em] text-ink-1" :class="headingClass(s.depth ?? 2)"><span v-if="s.number" class="mr-2 font-mono text-[12px] text-ink-4">{{ s.number }}</span>{{ s.heading }}</h2>
              <span class="flex shrink-0 items-center gap-2">
                <UiButton
                  v-if="canEdit && live && hosted && !draft" size="sm" variant="ghost" class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  :aria-label="`Propose a change to ${s.heading}`" @click="propose(s.id)"
                ><FilePen aria-hidden="true" /> Propose a change</UiButton>
                <NuxtLink v-if="pendingBySection.get(s.id)" :to="`/review/${pendingBySection.get(s.id)!.ref}`" :title="`${pendingBySection.get(s.id)!.ref}: a change to this section that isn’t published yet`">
                  <UiStatusPill :status="pendingBySection.get(s.id)!.status" />
                </NuxtLink>
              </span>
            </div>
            <div class="sp-prose" :class="s.heading && 'mt-2'" v-html="renderMarkdown(s.body)" />
          </section>
        </article>
        <UiEmpty v-else title="Nothing here yet" body="This document has no text." />
      </UiCard>
    </div>

    <aside class="flex min-w-0 flex-col gap-3">
      <UiTray :icon="PhSlidersHorizontal" title="Document control">
        <template v-if="canEdit" #actions><UiButton size="sm" variant="ghost" @click="propertiesOpen = true">{{ manage && !doc.archived ? 'Edit' : 'Details' }}</UiButton></template>
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-4 py-3 text-[12.5px]">
          <dt class="text-ink-4">Number</dt><dd class="font-mono text-[12px] text-ink-1">{{ doc.number }}</dd>
          <dt class="text-ink-4">Type</dt><dd class="text-ink-1">{{ typeLabel }}</dd>
          <dt class="text-ink-4">Department</dt><dd class="truncate text-ink-1">{{ doc.department?.name ?? 'None' }}</dd>
          <dt class="text-ink-4">Owner</dt><dd class="truncate text-ink-1">{{ doc.owner?.name ?? 'Nobody' }}</dd>
          <template v-if="inForce"><dt class="text-ink-4">In force</dt><dd class="text-ink-1"><span class="font-mono text-[12px]">{{ inForce.label }}</span> since {{ calendarDay(inForce.effectiveOn) }}</dd></template>
          <dt class="text-ink-4">Review</dt>
          <dd class="text-ink-1">
            {{ intervalLabel(doc.reviewIntervalMonths) }}<template v-if="live && doc.nextReviewOn">, next <span :class="review === 'overdue' ? 'text-bad' : review === 'due_soon' ? 'text-warn' : ''">{{ calendarDay(doc.nextReviewOn) }}</span></template>
          </dd>
          <dt class="text-ink-4">Read receipt</dt><dd class="text-ink-1">{{ doc.requiresAcknowledgment ? 'Required' : 'Not required' }}</dd>
          <template v-if="doc.archived"><dt class="text-ink-4">Kept until</dt><dd class="text-ink-1">{{ calendarDay(doc.archived.retainUntil) }}</dd></template>
        </dl>
      </UiTray>

      <UiTray v-if="acked" :icon="PhUsersThree" title="Read receipts" :meta="`${acked.done.length} of ${acked.total}`">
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

      <UiTray :icon="PhGitPullRequest" title="Pending changes" :meta="pending.length ? `${pending.length} open` : 'None'">
        <NuxtLink
          v-for="r in pending" :key="r.id" :to="r.kind === 'document' && r.status === 'draft' ? `/library/${doc.id}/edit` : `/review/${r.ref}`"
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

      <UiTray :icon="PhClockCounterClockwise" title="Version history" :meta="versions.length ? `${versions.length} ${versions.length === 1 ? 'version' : 'versions'}` : undefined">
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

      <UiTray v-if="live || doc.reviews.length" :icon="PhSealCheck" title="Reviews" :meta="doc.reviews.length ? `Last ${shortDate(doc.reviews[0]!.at)}` : 'None yet'">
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

      <UiTray v-if="doc.sections.length" :icon="PhListNumbers" title="Sections" :meta="`${doc.sections.length} indexed for matching`">
        <nav class="px-2 py-2" aria-label="Sections">
          <a
            v-for="s in doc.sections.filter((x) => x.heading)" :key="s.id" :href="`#s-${s.number}`"
            class="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-ink-3 hover:bg-surface-hover hover:text-ink-1"
          >
            <span class="w-8 shrink-0 font-mono text-[11px] text-ink-5">{{ s.number }}</span>
            <span class="truncate">{{ s.heading }}</span>
          </a>
        </nav>
      </UiTray>
    </aside>

    <SopProposeDialog v-if="canEdit && live" v-model:open="proposing" :document-id="doc.id" :section-id="proposeSection" />
    <LibraryPropertiesDialog v-model:open="propertiesOpen" :document="doc" />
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
  </div>
</template>
