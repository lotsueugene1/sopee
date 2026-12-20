<script setup lang="ts">
import { PhBooks, PhBroadcast, PhCircleHalf, PhClock, PhGauge, PhGitPullRequest, PhStack, PhUsers } from '@phosphor-icons/vue'
import { FilePen } from 'lucide-vue-next'
import type { Decision, Person, Revision, SopDocument, SourceKind } from '#shared/types/sopee'
import { CHANGE_TYPES, type ChangeType } from '#shared/workflow'

const { timeAgo } = useFormat()

definePageMeta({ crumbs: [{ label: 'Change requests' }] })
useHead({ title: 'Change requests · Sopee' })

const { revisions, decisionById, documentById, me, changeSets } = useSopee()
const canPropose = computed(() => !!me.value && me.value.access !== 'viewer')
const proposing = ref(false)
const filter = useQueryValue('show', 'open', ['open', 'changes', 'done', 'all'])
const query = ref('')

/*
 * One row per change request: a change to one section, or a change request across documents
 * (CR-…), whose changes are approved separately but publish together.
 */
type Row =
  | { kind: 'rev'; id: string; ref: string; title: string; status: string; createdAt: string; r: Revision; decision: Decision | null; doc: SopDocument }
  | { kind: 'set'; id: string; ref: string; title: string; status: string; createdAt: string; revs: Revision[]; decision: Decision | null; docs: SopDocument[]; approvers: Person[] }

const all = computed<Row[]>(() => {
  const inSet = new Set(changeSets.value.flatMap((c) => c.revisionIds))
  const singles: Row[] = revisions.value.filter((r) => !inSet.has(r.id)).map((r) => ({
    kind: 'rev', id: r.id, ref: r.ref, title: r.title, status: r.status, createdAt: r.createdAt, r, decision: decisionById(r.decisionId) ?? null, doc: documentById(r.documentId)!,
  }))
  const sets: Row[] = changeSets.value.map((c) => {
    const revs = revisions.value.filter((r) => r.changeSetId === c.id)
    // An open request shows where its changes are: sent back, or waiting on approvers
    const status = c.status === 'open' ? (revs.some((r) => r.status === 'changes_requested') ? 'changes_requested' : 'pending') : c.status
    const approvers = [...new Map(revs.flatMap((r) => r.approvers.map((a) => [a.person.id, a.person] as const))).values()]
    return { kind: 'set', id: c.id, ref: c.ref, title: c.title, status, createdAt: c.createdAt, revs, decision: decisionById(c.decisionId) ?? null, docs: revs.map((r) => documentById(r.documentId)!).filter(Boolean), approvers }
  })
  return [...singles, ...sets].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
})

const isOpen = (s: string) => s === 'pending' || s === 'changes_requested'
const counts = computed(() => ({
  open: all.value.filter((r) => isOpen(r.status)).length,
  changes: all.value.filter((r) => r.status === 'changes_requested').length,
  done: all.value.filter((r) => r.status === 'published' || r.status === 'rejected').length,
}))

const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return all.value
    .filter((r) =>
      filter.value === 'open' ? isOpen(r.status)
      : filter.value === 'changes' ? r.status === 'changes_requested'
      : filter.value === 'done' ? r.status === 'published' || r.status === 'rejected'
      : true)
    .filter((r) => !q || `${r.title} ${r.ref} ${r.kind === 'rev' ? r.doc?.title : r.docs.map((d) => `${d.number} ${d.title}`).join(' ')}`.toLowerCase().includes(q))
})

// Filters: status, who it's with, where it came from, and what it changes
const revsOf = (row: Row) => (row.kind === 'rev' ? [row.r] : row.revs)
const docsOf = (row: Row) => (row.kind === 'rev' ? [row.doc] : row.docs).filter(Boolean)
/** Whose turn it is: the pending approvers of the earliest stage still open */
function turnOf(r: Revision): Person[] {
  const pending = r.approvers.filter((a) => a.action === 'pending')
  const stage = Math.min(...pending.map((a) => a.stage ?? 1))
  return pending.filter((a) => (a.stage ?? 1) === stage).map((a) => a.person)
}
const you = (p: Person) => ({ ...p, name: p.id === me.value?.id ? `${p.name} (you)` : p.name })
const STATUS_ORDER = ['pending', 'changes_requested', 'approved', 'published', 'rejected', 'stale', 'draft']
const filters = useListFilters(searched, () => [
  { key: 'status', label: 'Status', choices: STATUS_ORDER.map((v) => ({ value: v, label: STATUS_LABEL[v] ?? v })), values: (row) => [row.status] },
  personFacet<Row>('waiting', 'Waiting on', (row) => revsOf(row).filter((r) => isOpen(r.status)).flatMap(turnOf).map(you)),
  personFacet<Row>('approver', 'Approver', (row) => revsOf(row).flatMap((r) => r.approvers.map((a) => you(a.person)))),
  personFacet<Row>('proposer', 'Proposed by', (row) => revsOf(row).map((r) => (r.proposedBy ? you(r.proposedBy) : null))),
  {
    key: 'source', label: 'Source', values: (row) => [row.decision?.source ?? 'sopee'],
    describe: (v) => ({ label: v === 'sopee' ? 'Written in Sopee' : SOURCE_LABEL[v as SourceKind] ?? v, hint: v === 'sopee' ? 'Not from a decision' : 'From a decision' }),
  },
  { key: 'doc', label: 'Document', values: (row) => docsOf(row).map((d) => d.id), describe: (id) => { const d = documentById(id); return { label: d ? `${d.number} ${d.title}` : 'A removed document' } } },
  { key: 'dept', label: 'Department', values: (row) => docsOf(row).map((d) => d.department?.name) },
  { key: 'type', label: 'Change type', values: (row) => revsOf(row).map((r) => r.changeType), describe: (v) => ({ label: CHANGE_TYPES[v as ChangeType]?.label ?? v }) },
  dateFacet<Row>('when', 'Created', (row) => row.createdAt),
])
const rows = computed(() => filters.results)
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader title="Change requests" hidden>
      <template v-if="canPropose" #actions><UiButton variant="primary" @click="proposing = true"><FilePen aria-hidden="true" /> Propose a change</UiButton></template>
    </UiPageHeader>
    <ReviewProposeDialog v-if="canPropose" v-model:open="proposing" />

    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search changes or SOPs" :width="300" class="max-sm:w-full!" />
      <UiFilterPills v-model="filter" label="Show" :options="[
        { value: 'open', label: 'Needs review', count: counts.open },
        { value: 'changes', label: 'Changes requested', count: counts.changes },
        { value: 'done', label: 'Done', count: counts.done },
        { value: 'all', label: 'All', count: all.length },
      ]" />
      <UiFilters :state="filters" />
      <template #meta>{{ filters.active ? `${rows.length} of ${searched.length}` : 'Nothing publishes until its approvers sign off' }}</template>
    </UiToolbar>

    <div v-if="rows.length" class="overflow-x-auto border-t-[0.5px] border-line">
      <table class="sp-table min-w-[960px]">
        <thead>
          <tr>
            <UiTh :icon="PhGitPullRequest" class="w-full">Change</UiTh>
            <UiTh :icon="PhBooks">SOP</UiTh>
            <UiTh :icon="PhBroadcast">Source</UiTh>
            <UiTh :icon="PhGauge">Confidence</UiTh>
            <UiTh :icon="PhUsers">Approvers</UiTh>
            <UiTh :icon="PhCircleHalf">Status</UiTh>
            <UiTh :icon="PhClock" align="right">Created</UiTh>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id" class="cursor-pointer" @click="navigateTo(`/review/${row.ref}`)">
            <td class="max-w-0 min-w-[260px] py-2">
              <NuxtLink :to="`/review/${row.ref}`" class="block truncate font-medium text-ink-1 hover:underline" @click.stop>{{ row.title }}</NuxtLink>
              <span class="font-mono text-[11px]/4 text-ink-4">{{ row.ref }}<template v-if="row.kind === 'set'"> · {{ row.revs.length }} changes, published together</template></span>
            </td>
            <td>
              <span v-if="row.kind === 'rev'" class="flex items-center gap-2 whitespace-nowrap"><BrandPlatform :kind="row.doc.platform" /> {{ row.doc.title }}</span>
              <span v-else class="flex items-center gap-2 whitespace-nowrap" :title="row.docs.map((d) => `${d.number} ${d.title}`).join(', ')"><PhStack :size="16" weight="fill" class="text-ink-4" aria-hidden="true" /> {{ row.docs.map((d) => d.number).join(', ') }}</span>
            </td>
            <td>
              <span v-if="row.decision" class="flex items-center gap-2 whitespace-nowrap"><BrandSource :kind="row.decision.source" :size="15" /> {{ row.decision.channel }}</span>
              <span v-else-if="row.kind === 'rev'" class="flex items-center gap-2 whitespace-nowrap"><UiAvatar :initials="row.r.proposedBy?.initials ?? '?'" :size="18" /> {{ row.r.proposedBy?.name.split(' ')[0] ?? 'A former member' }}</span>
              <span v-else class="whitespace-nowrap text-ink-4">Proposed directly</span>
            </td>
            <td>
              <span v-if="row.decision" class="flex items-center gap-2"><UiMeter :value="row.decision.confidence" class="w-14" /> <span class="font-mono text-[12px] text-ink-3 tabular-nums">{{ percent(row.decision.confidence) }}</span></span>
              <span v-else class="whitespace-nowrap text-ink-5">Not scored</span>
            </td>
            <td>
              <span class="flex -space-x-1.5">
                <template v-if="row.kind === 'rev'">
                  <span v-for="a in row.r.approvers" :key="`${a.stage}:${a.person.id}`" class="rounded-full ring-2 ring-surface-app" :title="`${a.person.name}: ${a.action.replace('_', ' ')}`">
                    <UiAvatar :initials="a.person.initials" :size="22" />
                  </span>
                </template>
                <template v-else>
                  <span v-for="p in row.approvers" :key="p.id" class="rounded-full ring-2 ring-surface-app" :title="p.name">
                    <UiAvatar :initials="p.initials" :size="22" />
                  </span>
                </template>
              </span>
            </td>
            <td><UiStatusPill :status="row.status" /></td>
            <td class="text-right whitespace-nowrap text-ink-4">{{ timeAgo(row.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <UiEmpty v-else class="border-t-[0.5px] border-line" :title="filter === 'open' ? 'Nothing to review' : 'Nothing matches'" :body="filter === 'open' ? 'New changes show up here as soon as Sopee drafts one or someone proposes one.' : 'Try another filter or search.'">
      <template #icon><PhGitPullRequest :size="20" weight="fill" /></template>
    </UiEmpty>
  </div>
</template>
