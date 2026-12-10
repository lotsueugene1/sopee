<script setup lang="ts">
import { PhBooks, PhCalendarCheck, PhGitPullRequest, PhSealCheck, PhStack, PhUser } from '@phosphor-icons/vue'
import { FileSpreadsheet, FileUp, Plus } from 'lucide-vue-next'
import { DOC_TYPES, REVIEW_SOON_DAYS, reviewState } from '#shared/library'
import type { SopDocument } from '#shared/types/sopee'

definePageMeta({ crumbs: [{ label: 'Library' }] })
useHead({ title: 'Library · Sopee' })

const sopee = useSopee()
const { documents, me, canEdit } = sopee
const { calendarDay, today } = useFormat()
const { notify } = useToast()

type View = 'all' | 'drafts' | 'review' | 'ack' | 'archived'
const VIEWS: View[] = ['all', 'drafts', 'review', 'ack', 'archived']
const view = useQueryValue<View>('view', 'all', VIEWS)
const query = ref('')

const active = computed(() => documents.value.filter((d) => !d.archived))
const reviewDue = (d: SopDocument) => d.status === 'published' && ['overdue', 'due_soon'].includes(reviewState(d.nextReviewOn, today()) ?? '')
const IN_VIEW: Record<View, (d: SopDocument) => boolean> = {
  all: (d) => !d.archived,
  drafts: (d) => d.status === 'draft' || (!d.archived && !!d.openDraft),
  review: reviewDue,
  ack: (d) => needsAcknowledgment(d, me.value?.id),
  archived: (d) => !!d.archived,
}
const counts = computed(() => Object.fromEntries(VIEWS.map((v) => [v, documents.value.filter(IN_VIEW[v]).length])) as Record<View, number>)
const options = computed(() => [
  { value: 'all', label: 'All', count: counts.value.all },
  ...(canEdit.value || counts.value.drafts ? [{ value: 'drafts', label: 'Drafts', count: counts.value.drafts }] : []),
  { value: 'review', label: 'Review due', count: counts.value.review },
  ...(counts.value.ack || view.value === 'ack' ? [{ value: 'ack', label: 'To read', count: counts.value.ack }] : []),
  { value: 'archived', label: 'Archived', count: counts.value.archived },
])

const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return documents.value
    .filter(IN_VIEW[view.value])
    .filter((d) => !q || `${d.number} ${d.title} ${d.department?.name ?? ''} ${d.owner?.name ?? ''} ${DOC_TYPES[d.docType]?.label ?? ''}`.toLowerCase().includes(q))
})

// Filters: where it sits, who owns it, what it is, and what it needs
const REVIEW_CHOICES = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'due_soon', label: `Due within ${REVIEW_SOON_DAYS} days` },
  { value: 'ok', label: 'On schedule' },
  { value: 'none', label: 'No review date' },
]
const filters = useListFilters(searched, () => [
  { key: 'standing', label: 'Status', choices: Object.entries(STANDING).map(([value, s]) => ({ value, label: s.label })), values: (d) => [standing(d, today())] },
  { key: 'dept', label: 'Department', values: (d) => [d.department?.name ?? 'General'] },
  personFacet<SopDocument>('owner', 'Owner', (d) => [d.owner]),
  { key: 'type', label: 'Type', values: (d) => [d.docType], describe: (v) => ({ label: DOC_TYPES[v as SopDocument['docType']]?.label ?? v }) },
  { key: 'review', label: 'Next review', choices: REVIEW_CHOICES, values: (d) => [d.status === 'published' ? reviewState(d.nextReviewOn, today()) : 'none'] },
  { key: 'reads', label: 'Read confirmation', choices: [{ value: 'yes', label: 'Everyone confirms reading' }, { value: 'no', label: 'Not asked' }], test: (d, v) => d.requiresAcknowledgment === (v === 'yes') },
  { key: 'changes', label: 'Changes in review', choices: [{ value: 'yes', label: 'Has changes in review' }, { value: 'no', label: 'None' }], test: (d, v) => (d.pendingRevisions > 0) === (v === 'yes') },
  dateFacet<SopDocument>('updated', 'Updated', (d) => d.updatedAt),
])
const rows = computed(() => filters.results)

const meta = computed(() => {
  const overdue = active.value.filter((d) => d.status === 'published' && reviewState(d.nextReviewOn, today()) === 'overdue').length
  const inUse = active.value.filter((d) => d.status === 'published').length
  return `${inUse} in use${overdue ? ` · ${overdue} overdue for review` : ''}`
})

function nextReview(d: SopDocument) {
  if (d.archived) return { text: `Kept until ${calendarDay(d.archived.retainUntil)}`, tone: 'text-ink-4' }
  if (d.status !== 'published' || !d.nextReviewOn) return { text: '—', tone: 'text-ink-5' }
  const s = reviewState(d.nextReviewOn, today())
  return { text: calendarDay(d.nextReviewOn), tone: s === 'overdue' ? 'text-bad' : s === 'due_soon' ? 'text-warn' : 'text-ink-3' }
}

const creating = ref(false)
const exporting = ref(false)
async function exportReport() {
  exporting.value = true
  try {
    await downloadFile(`/api/documents/report?orgId=${sopee.orgId.value}`)
  } catch (e) {
    notify(apiError(e, 'Could not export the report.'))
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader title="Library" hidden>
      <template #actions>
        <UiButton v-if="canEdit" :disabled="exporting" title="Every document with its number, owner, version in force, signatures, review dates and read receipts" @click="exportReport">
          <FileSpreadsheet aria-hidden="true" /> {{ exporting ? 'Exporting…' : 'Control report' }}
        </UiButton>
        <UiButton v-if="canEdit" to="/library/upload"><FileUp aria-hidden="true" /> Import</UiButton>
        <UiButton v-if="canEdit" variant="primary" @click="creating = true"><Plus aria-hidden="true" /> New document</UiButton>
      </template>
    </UiPageHeader>

    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search number, title, owner" :width="280" class="max-sm:w-full!" />
      <UiFilterPills v-model="view" label="Show" :options="options" />
      <UiFilters :state="filters" />
      <template #meta>{{ meta }}</template>
    </UiToolbar>

    <div v-if="rows.length" class="overflow-x-auto border-t-[0.5px] border-line">
      <table class="sp-table min-w-[960px]">
        <thead>
          <tr>
            <UiTh :icon="PhBooks" class="w-full">Document</UiTh>
            <UiTh :icon="PhSealCheck">Status</UiTh>
            <UiTh :icon="PhUser">Owner</UiTh>
            <UiTh :icon="PhStack">Version</UiTh>
            <UiTh :icon="PhCalendarCheck">{{ view === 'archived' ? 'Retention' : 'Next review' }}</UiTh>
            <UiTh :icon="PhGitPullRequest" align="right">Changes</UiTh>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in rows" :key="d.id" class="cursor-pointer" @click="navigateTo(`/library/${d.id}`)">
            <td class="max-w-0 min-w-[320px] py-2">
              <span class="flex items-center gap-3">
                <span class="w-[62px] shrink-0 font-mono text-[12px] text-ink-4">{{ d.number }}</span>
                <span class="min-w-0 flex-1">
                  <NuxtLink :to="`/library/${d.id}`" class="block truncate font-medium text-ink-1 hover:underline" @click.stop>{{ d.title }}</NuxtLink>
                  <span class="flex items-center gap-1.5 truncate text-[12px]/4 text-ink-4">
                    {{ DOC_TYPES[d.docType]?.label ?? 'Document' }}<template v-if="d.department"> · {{ d.department.name }}</template>
                    <template v-if="d.syncMode === 'linked'"> · <BrandPlatform :kind="d.platform" :size="12" /> {{ platformLabel[d.platform] }}</template>
                  </span>
                </span>
              </span>
            </td>
            <td class="whitespace-nowrap"><LibraryDocStatus :document="d" /></td>
            <td>
              <span v-if="d.owner" class="flex items-center gap-2 whitespace-nowrap"><UiAvatar :initials="d.owner.initials" :size="20" /> {{ d.owner.name }}</span>
              <span v-else class="text-ink-5">Nobody</span>
            </td>
            <td class="font-mono text-[12px] whitespace-nowrap text-ink-3">{{ d.versionLabel ?? '—' }}</td>
            <td class="whitespace-nowrap" :class="nextReview(d).tone">{{ nextReview(d).text }}</td>
            <td class="text-right whitespace-nowrap">
              <UiPill v-if="d.openDraft && d.status !== 'draft'" :tone="d.openDraft.status === 'draft' ? 'idle' : 'warn'">{{ d.openDraft.status === 'draft' ? 'New version drafted' : 'New version in review' }}</UiPill>
              <UiPill v-else-if="d.pendingRevisions" tone="warn">{{ d.pendingRevisions }} pending</UiPill>
              <span v-else class="text-ink-5">None</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <UiEmpty
      v-else class="border-t-[0.5px] border-line"
      :title="!documents.length ? 'No documents yet' : view === 'review' ? 'No reviews due' : view === 'ack' ? 'You’re all caught up' : view === 'drafts' ? 'No drafts' : view === 'archived' ? 'Nothing archived' : 'No documents match'"
      :body="!documents.length
        ? 'Write SOPs, policies, work instructions and checklists from a template, or import Word, PDF or Markdown files.'
        : view === 'review' ? 'Every document was reviewed on schedule.' : view === 'ack' ? 'You’ve read the current version of everything that asks for it.'
          : view === 'archived' && !query.trim() ? 'Documents taken out of use show up here, kept for your retention period. To archive one, open it and choose Archive from its ⋯ menu.'
            : 'Try another filter or search.'"
    >
      <template #icon><PhBooks :size="20" weight="fill" /></template>
      <div v-if="!documents.length && canEdit" class="flex gap-2">
        <UiButton to="/library/upload"><FileUp aria-hidden="true" /> Import</UiButton>
        <UiButton variant="primary" @click="creating = true"><Plus aria-hidden="true" /> New document</UiButton>
      </div>
    </UiEmpty>
    <LibraryNewDocumentDialog v-if="canEdit" v-model:open="creating" />
  </div>
</template>
