<script setup lang="ts">
import { PhBroadcast, PhChatCenteredText, PhChatsCircle, PhCircleHalf, PhClock, PhSealCheck, PhShapes, PhUsersThree } from '@phosphor-icons/vue'
import { FilePen } from 'lucide-vue-next'
import type { Decision, SourceKind } from '#shared/types/sopee'
import { KIND_HINT, KIND_LABEL, needsConfirmation, readyToDraft } from '#shared/decisions'
import { CHANGE_TYPES, type ChangeType } from '#shared/workflow'

const { timeAgo } = useFormat()

definePageMeta({ crumbs: [{ label: 'Decisions' }] })
useHead({ title: 'Decisions · Sopee' })

const route = useRoute()
const { decisions, revisions, me, runJobs, integrations, departments } = useSopee()
const filter = useQueryValue<string>('filter', 'all')
const query = ref(String(route.query.focus ?? ''))

const revisionFor = (id: string) => revisions.value.find((r) => r.decisionId === id)
const STATUSES = ['detected', 'matched', 'pending', 'approved', 'rejected', 'dismissed'] as const
const confirmable = computed(() => decisions.value.filter(needsConfirmation))
const matches = (d: Decision) => filter.value === 'all' || (filter.value === 'confirm' ? needsConfirmation(d) : d.status === filter.value)

const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return decisions.value
    .filter(matches)
    .filter((d) => !q || `${d.summary} ${d.ref} ${d.channel} ${d.impactedTeams.join(' ')} ${d.decidedBy?.name ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt))
})

// Filters: where it was said, by whom, for which teams, and how it stands
const AUTHORITY_CHOICES = [
  { value: 'needs', label: 'Needs confirming' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'authorized', label: 'Authorized' },
  { value: 'not', label: 'Not authorized' },
  { value: 'unchecked', label: 'Not checked' },
]
const authorityKey = (d: Decision) =>
  d.kind === 'suggestion' ? 'unchecked' : d.confirmedAt ? 'confirmed' : needsConfirmation(d) ? 'needs'
  : d.authority === 'authorized' ? 'authorized' : d.authority === 'unauthorized' || d.authority === 'unclear' ? 'not' : 'unchecked'
const teamName = (t: string) => departments.value.find((d) => d.name.trim().toLowerCase() === t.trim().toLowerCase())?.name ?? t.trim()
const filters = useListFilters(searched, () => [
  { key: 'source', label: 'Source', values: (d) => [d.source], describe: (v) => ({ label: SOURCE_LABEL[v as SourceKind] ?? v }) },
  { key: 'channel', label: 'Channel or meeting', values: (d) => [d.channel] },
  personFacet<Decision>('by', 'Decided by', (d) => [d.decidedBy ? { id: d.decidedBy.userId ?? `name:${d.decidedBy.name}`, name: d.decidedBy.name, initials: initials(d.decidedBy.name) } : null]),
  { key: 'team', label: 'Team affected', values: (d) => d.impactedTeams.map(teamName) },
  { key: 'authority', label: 'Authority', choices: AUTHORITY_CHOICES, test: (d, v) => authorityKey(d) === v },
  { key: 'kind', label: 'Kind', choices: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })), values: (d) => [d.kind] },
  { key: 'type', label: 'Change type', values: (d) => [d.changeType], describe: (v) => ({ label: CHANGE_TYPES[v as ChangeType]?.label ?? v }) },
  dateFacet<Decision>('when', 'Detected', (d) => d.detectedAt),
])
const rows = computed(() => filters.results)
const canPropose = computed(() => !!me.value && me.value.access !== 'viewer')
const drafting = ref<Decision | null>(null)
const draftOpen = computed({ get: () => !!drafting.value, set: (v) => !v && (drafting.value = null) })
const canDraft = (d: Decision) => canPropose.value && !revisionFor(d.id) && (d.status === 'detected' || d.status === 'matched') && readyToDraft(d)
const count = (s: string) => decisions.value.filter((d) => d.status === s).length
const KIND_TONE = { decision: 'accent', proposal: 'info', suggestion: 'idle' } as const
/** The authority column: only what someone needs to act on, or has settled, stands out */
function authorityOf(d: Decision): { label: string; tone: 'ok' | 'warn' | 'idle' } | null {
  if (d.kind === 'suggestion') return null
  if (d.confirmedAt) return { label: 'Confirmed', tone: 'ok' }
  if (needsConfirmation(d)) return { label: 'Needs confirming', tone: 'warn' }
  if (d.authority === 'authorized') return { label: 'Authorized', tone: 'ok' }
  if (d.authority === 'unauthorized' || d.authority === 'unclear') return { label: 'Not authorized', tone: 'idle' }
  return null
}

// "Check now": read conversations that have arrived since, without waiting for them to go quiet
const listening = computed(() => integrations.value.some((i) => (i.provider === 'slack' || i.provider === 'teams' || i.provider === 'notetaker') && i.status === 'connected'))
const checking = ref(false)
const { notify } = useToast()
async function checkNow() {
  checking.value = true
  const r = await runJobs(true)
  checking.value = false
  notify(r.error ?? (r.done ? `Read ${r.done} ${r.done === 1 ? 'conversation' : 'conversations'}${r.remaining ? `; ${r.remaining} more waiting` : ''}` : 'No new conversations to read'))
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader title="Decisions" hidden />

    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search decisions, channels or teams" :width="300" class="max-sm:w-full!" />
      <UiFilterPills v-model="filter" label="Status" :options="[
        { value: 'all', label: 'All', count: decisions.length },
        ...(confirmable.length || filter === 'confirm' ? [{ value: 'confirm', label: 'Needs confirming', count: confirmable.length }] : []),
        ...STATUSES.filter((s) => s !== 'dismissed' || count(s) || filter === s).map((s) => ({ value: s, label: s === 'pending' ? 'In review' : s[0]!.toUpperCase() + s.slice(1), count: count(s) })),
      ]" />
      <UiFilters :state="filters" />
      <UiButton v-if="listening && canPropose" size="sm" variant="ghost" :disabled="checking" title="Read conversations that arrived since the last check" @click="checkNow">{{ checking ? 'Checking…' : 'Check now' }}</UiButton>
      <template #meta>{{ rows.length === decisions.length ? `${decisions.length} found in conversations` : `${rows.length} of ${decisions.length}` }}</template>
    </UiToolbar>

    <div v-if="rows.length" class="overflow-x-auto border-t-[0.5px] border-line">
      <table class="sp-table min-w-[1000px]">
        <thead>
          <tr>
            <UiTh :icon="PhChatCenteredText" class="w-full">Decision</UiTh>
            <UiTh :icon="PhShapes">Kind</UiTh>
            <UiTh :icon="PhBroadcast">Source</UiTh>
            <UiTh :icon="PhUsersThree">Teams</UiTh>
            <UiTh :icon="PhSealCheck">Authority</UiTh>
            <UiTh :icon="PhCircleHalf">Status</UiTh>
            <UiTh :icon="PhClock" align="right">Detected</UiTh>
            <th class="w-px"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in rows" :key="d.id" class="cursor-pointer" @click="navigateTo(`/decisions/${d.ref}`)">
            <td class="max-w-0 min-w-[300px] py-2">
              <NuxtLink :to="`/decisions/${d.ref}`" class="block truncate font-medium text-ink-1 hover:underline" @click.stop>{{ d.summary }}</NuxtLink>
              <p class="truncate text-[12px]/4 text-ink-4"><span class="font-mono text-[11px]">{{ d.ref }}</span><template v-if="d.decidedBy"> · {{ d.decidedBy.name }}</template> · “{{ d.quote }}”</p>
            </td>
            <td><UiPill :tone="KIND_TONE[d.kind]" :title="KIND_HINT[d.kind]">{{ KIND_LABEL[d.kind] }}</UiPill></td>
            <td><span class="flex items-center gap-2 whitespace-nowrap"><BrandSource :kind="d.source" :size="15" /> {{ d.channel }}</span></td>
            <td><span class="flex gap-1"><UiPill v-for="t in d.impactedTeams.slice(0, 2)" :key="t">{{ t }}</UiPill><UiPill v-if="d.impactedTeams.length > 2">+{{ d.impactedTeams.length - 2 }}</UiPill></span></td>
            <td class="whitespace-nowrap">
              <UiPill v-if="authorityOf(d)" :tone="authorityOf(d)!.tone" dot :title="d.authorityReason">{{ authorityOf(d)!.label }}</UiPill>
              <span v-else class="text-ink-4">—</span>
            </td>
            <td><UiStatusPill :status="d.status" /></td>
            <td class="text-right whitespace-nowrap text-ink-4">{{ timeAgo(d.detectedAt) }}</td>
            <td class="whitespace-nowrap text-right">
              <span class="flex justify-end gap-1.5">
                <UiButton size="sm" icon variant="ghost" :to="`/assistant?about=decision:${d.ref}`" :aria-label="`Ask the assistant about ${d.ref}`" title="Ask the assistant about this decision" @click.stop><PhChatsCircle weight="fill" aria-hidden="true" /></UiButton>
                <UiButton v-if="canDraft(d)" size="sm" @click.stop="drafting = d"><FilePen aria-hidden="true" /> Draft change</UiButton>
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <UiEmpty v-else class="border-t-[0.5px] border-line" :title="decisions.length ? 'No decisions match' : 'No decisions yet'" :body="decisions.length ? 'Try another filter or search.' : 'Connect Slack or Teams in Integrations and Sopee will list the decisions it hears here.'">
      <template #icon><PhChatCenteredText :size="20" weight="fill" /></template>
    </UiEmpty>
    <SopProposeDialog v-if="canPropose" v-model:open="draftOpen" :decision="drafting" />
  </div>
</template>
