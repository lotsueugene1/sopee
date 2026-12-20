<script setup lang="ts">
import { PhClock, PhInfo, PhPulse, PhUser } from '@phosphor-icons/vue'
import { Download } from 'lucide-vue-next'

const { shortDate, clockTime, dayLabel } = useFormat()

definePageMeta({ crumbs: [{ label: 'Audit log' }] })
useHead({ title: 'Audit log · Sopee' })

const { auditEvents } = useSopee()
const filter = useQueryValue('actor', 'all', ['all', 'people', 'sopee'])
const query = ref('')

const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return auditEvents.value
    .filter((e) => filter.value === 'all' || (filter.value === 'sopee' ? e.actor === 'sopee' : e.actor !== 'sopee'))
    .filter((e) => !q || `${e.action} ${e.subject} ${e.detail ?? ''} ${e.actor === 'sopee' ? 'sopee' : e.actor.name}`.toLowerCase().includes(q))
})

// Filters: who did it, what part of Sopee it touched, and when
type Event = (typeof auditEvents.value)[number]
const AREAS: { value: string; label: string; prefixes: string[] }[] = [
  { value: 'decisions', label: 'Decisions and authority', prefixes: ['decision', 'decision_authority'] },
  { value: 'changes', label: 'Changes and approvals', prefixes: ['revision', 'change_set'] },
  { value: 'library', label: 'Documents', prefixes: ['document', 'library', 'department'] },
  { value: 'training', label: 'Training', prefixes: ['training'] },
  { value: 'meetings', label: 'Meetings and transcripts', prefixes: ['meeting', 'transcript'] },
  { value: 'people', label: 'Members and invitations', prefixes: ['member', 'invitation'] },
  { value: 'settings', label: 'Workspace settings and rules', prefixes: ['organization', 'workflow', 'reminders'] },
  { value: 'integrations', label: 'Integrations', prefixes: ['integration'] },
]
const areaOf = (e: Event) => AREAS.find((a) => a.prefixes.includes((e.code ?? '').split('.')[0]!))?.value ?? 'other'
const filters = useListFilters(searched, () => [
  personFacet<Event>('who', 'Person', (e) => [e.actor === 'sopee' ? null : e.actor]),
  { key: 'area', label: 'Area', choices: [...AREAS.map(({ value, label }) => ({ value, label })), { value: 'other', label: 'Other' }], values: (e) => [areaOf(e)] },
  { key: 'event', label: 'Event', values: (e) => [e.code], describe: (code) => ({ label: auditEventName(code) }) },
  dateFacet<Event>('when', 'Date', (e) => e.at),
])
const rows = computed(() => filters.results)

type Row = { type: 'day'; key: string; label: string; count: number } | { type: 'event'; key: string; e: (typeof rows.value)[number] }
// Events under a heading for each day, newest first, like the rows already are
const grouped = computed<Row[]>(() => {
  const out: Row[] = []
  let day: Extract<Row, { type: 'day' }> | undefined
  for (const e of rows.value) {
    const label = dayLabel(e.at)
    if (!day || day.label !== label) {
      day = { type: 'day', key: `day-${e.id}`, label, count: 0 }
      out.push(day)
    }
    day.count++
    out.push({ type: 'event', key: e.id, e })
  }
  return out
})

function exportCsv() {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  const lines = [['time', 'actor', 'action', 'subject', 'detail'].join(',')]
  for (const e of rows.value) lines.push([e.at, e.actor === 'sopee' ? 'Sopee' : e.actor.name, e.action, e.subject, e.detail ?? ''].map(esc).join(','))
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `sopee-audit-${new Date().toISOString().slice(0, 10)}.csv` })
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader title="Audit log" hidden>
      <template #actions><UiButton :disabled="!rows.length" @click="exportCsv"><Download aria-hidden="true" /> Export CSV</UiButton></template>
    </UiPageHeader>

    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search events, like “approved” or “REV-4287”" :width="340" class="max-sm:w-full!" />
      <UiFilterPills v-model="filter" label="Who" :options="[{ value: 'all', label: 'Everyone' }, { value: 'people', label: 'People' }, { value: 'sopee', label: 'Sopee' }]" />
      <UiFilters :state="filters" />
      <template #meta>{{ filters.active ? `${rows.length} of ${searched.length} · ` : '' }}Records can’t be edited or deleted</template>
    </UiToolbar>

    <div v-if="rows.length" class="overflow-x-auto border-t-[0.5px] border-line">
      <table class="sp-table min-w-[820px]">
        <thead>
          <tr>
            <UiTh :icon="PhClock" class="w-[96px]">When</UiTh>
            <UiTh :icon="PhUser" class="w-[220px]">Who</UiTh>
            <UiTh :icon="PhPulse">What</UiTh>
            <UiTh :icon="PhInfo">Detail</UiTh>
          </tr>
        </thead>
        <tbody>
          <template v-for="row in grouped" :key="row.key">
            <tr v-if="row.type === 'day'" class="sp-table-group">
              <td colspan="4">
                <span class="flex items-center gap-2 text-[12.5px]/4">
                  <span class="font-medium tracking-[-0.005em] text-ink-1">{{ row.label }}</span>
                  <span class="text-[12px] text-ink-5">{{ row.count === 1 ? '1 event' : `${row.count} events` }}</span>
                </span>
              </td>
            </tr>
            <tr v-else>
              <td class="whitespace-nowrap"><time class="font-mono text-[12px] text-ink-3" :datetime="row.e.at" :title="`${shortDate(row.e.at)} ${clockTime(row.e.at)}`">{{ clockTime(row.e.at) }}</time></td>
              <td>
                <span class="flex items-center gap-2 whitespace-nowrap">
                  <BrandMark v-if="row.e.actor === 'sopee'" :size="18" />
                  <UiAvatar v-else :initials="row.e.actor.initials" :size="18" />
                  <span class="text-ink-1">{{ row.e.actor === 'sopee' ? 'Sopee' : row.e.actor.name }}</span>
                </span>
              </td>
              <td class="max-w-[460px] truncate">{{ row.e.action }} <span class="text-ink-1">{{ row.e.subject }}</span></td>
              <td class="max-w-[360px] truncate text-ink-4">{{ row.e.detail ?? '' }}</td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <UiEmpty v-else class="border-t-[0.5px] border-line" :title="auditEvents.length ? 'Nothing matches' : 'Nothing yet'" body="Detections, drafts, edits, approvals, publishes and settings changes all show up here, with who did them.">
      <template #icon><PhPulse :size="20" weight="fill" /></template>
    </UiEmpty>
  </div>
</template>
