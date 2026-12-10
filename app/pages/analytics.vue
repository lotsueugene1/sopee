<script setup lang="ts">
import { PhChartBar, PhCheckCircle, PhClock, PhGauge, PhChatCenteredText } from '@phosphor-icons/vue'
import type { Figure } from '~/components/ui/Figures.vue'
import { SERIES, SOURCE_SLOT } from '~/config/viz'
import type { VizTokens } from '~/composables/useVizTokens'
import type { Decision, SourceKind } from '#shared/types/sopee'

definePageMeta({ crumbs: [{ label: 'Analytics' }] })
useHead({ title: 'Analytics · Sopee' })

const sopee = useSopee()

// One filter row scopes everything below it: the date range, and which decisions count.
// Changes count when they came from the decisions shown (changes written straight in Sopee
// count only while nothing is filtered).
const teamName = (t: string) => sopee.departments.value.find((d) => d.name.trim().toLowerCase() === t.trim().toLowerCase())?.name ?? t.trim()
const filters = useListFilters(sopee.decisions, () => [
  { key: 'source', label: 'Source', values: (d) => [d.source], describe: (v) => ({ label: SOURCE_LABEL[v as SourceKind] ?? v }) },
  { key: 'team', label: 'Team affected', values: (d) => d.impactedTeams.map(teamName) },
  personFacet<Decision>('by', 'Decided by', (d) => [d.decidedBy ? { id: d.decidedBy.userId ?? `name:${d.decidedBy.name}`, name: d.decidedBy.name, initials: initials(d.decidedBy.name) } : null]),
])
const decisions = computed(() => filters.results)
const revisions = computed(() => {
  if (!filters.active) return sopee.revisions.value
  const ids = new Set(decisions.value.map((d) => d.id))
  return sopee.revisions.value.filter((r) => r.decisionId && ids.has(r.decisionId))
})
const weeklyDecisions = computed(() => analyticsSeries(decisions.value, revisions.value))
const timeToApproval = computed(() => weeklyDecisions.value.timeToApproval)

const range = ref('8')
const n = computed(() => Number(range.value))
const weeks = computed(() => weeklyDecisions.value.weeks.slice(-n.value))
const slice = <T,>(xs: T[]) => xs.slice(-n.value)
const SOURCES = [
  { key: 'slack', label: 'Slack' },
  { key: 'meeting', label: 'Meetings' },
  { key: 'teams', label: 'Teams' },
] as const
const bySource = computed(() => SOURCES.map((s) => ({ ...s, values: slice(weeklyDecisions.value[s.key]) })))
/** Median hours per week; null where nothing was published that week (drawn as a gap, never as 0). */
const ttaValues = computed(() => slice(timeToApproval.value))

const total = computed(() => bySource.value.reduce((sum, s) => sum + s.values.reduce((a, b) => a + b, 0), 0))
const prevTotal = computed(() => {
  const all = SOURCES.reduce((sum, s) => sum + weeklyDecisions.value[s.key].slice(-2 * n.value, -n.value).reduce((a: number, b: number) => a + b, 0), 0)
  return all || null
})
const delta = computed(() => (prevTotal.value ? Math.round(((total.value - prevTotal.value) / prevTotal.value) * 100) : null))
const known = computed(() => ttaValues.value.filter((v): v is number => v != null))
const latestTta = computed(() => known.value.at(-1) ?? null)
const firstTta = computed(() => (known.value.length > 1 ? known.value[0]! : null))
const lastKnownIndex = computed(() => ttaValues.value.findLastIndex((v) => v != null))
const avgConfidence = computed(() => (decisions.value.length ? decisions.value.reduce((a, d) => a + d.confidence, 0) / decisions.value.length : 0))
const decided = computed(() => decisions.value.filter((d) => d.status === 'approved' || d.status === 'rejected'))
const figures = computed<Figure[]>(() => [
  {
    label: 'Decisions detected', value: total.value, icon: PhChatCenteredText, to: '/decisions',
    note: delta.value === null ? 'No earlier period to compare' : `${delta.value >= 0 ? 'Up' : 'Down'} ${Math.abs(delta.value)}% on the ${n.value} weeks before`,
    dot: delta.value === null ? '' : delta.value >= 0 ? 'bg-ok' : 'bg-idle',
  },
  {
    label: 'Time to approval', value: latestTta.value ?? '—', suffix: latestTta.value == null ? '' : 'hours, median', icon: PhClock,
    note: latestTta.value == null ? 'Nothing published in this range' : firstTta.value == null || firstTta.value === latestTta.value ? 'From draft to publish' : `${latestTta.value < firstTta.value ? 'Down' : 'Up'} from ${firstTta.value}h in this range`,
    dot: latestTta.value != null && firstTta.value != null && firstTta.value !== latestTta.value ? (latestTta.value < firstTta.value ? 'bg-ok' : 'bg-warn') : '',
  },
  { label: 'Average confidence', value: percent(avgConfidence.value), icon: PhGauge, note: `Across ${decisions.value.length} decisions` },
  { label: 'Approval rate', value: decided.value.length ? percent(decided.value.filter((d) => d.status === 'approved').length / decided.value.length) : '—', icon: PhCheckCircle, note: decided.value.length ? `Of ${decided.value.length} decided` : 'Nothing decided yet' },
])

const byTeam = computed(() => {
  const counts = new Map<string, number>()
  for (const d of decisions.value) for (const t of d.impactedTeams) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
})

/* Stacked columns: ≤24px, 4px rounded data-end on the top non-zero segment, 2px surface gap */
function buildStack(t: VizTokens) {
  const c = baseChrome(t)
  return {
    ...c,
    grid: { left: 32, right: 12, top: 16, bottom: 28 },
    tooltip: {
      ...c.tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.grid, opacity: 0.6 } },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]!.dataIndex
        const rows = bySource.value.map((s) => ({ color: t.series[SOURCE_SLOT[s.key]!]!, label: s.label, value: String(s.values[i]) }))
        return tooltipBody(t, `Week of ${weeks.value[i]}`, rows)
      },
    },
    xAxis: { type: 'category', data: weeks.value, axisLine: c.axisLine, axisTick: { show: false }, axisLabel: c.axisLabel },
    yAxis: { type: 'value', minInterval: 1, axisLabel: c.axisLabel, splitLine: c.splitLine, axisLine: { show: false } },
    series: bySource.value.map((s, si) => ({
      name: s.label,
      type: 'bar',
      stack: 'decisions',
      barMaxWidth: 24,
      emphasis: { focus: 'none', itemStyle: { opacity: 0.85 } },
      itemStyle: { color: t.series[SOURCE_SLOT[s.key]!], borderColor: t.surface, borderWidth: 1 },
      data: s.values.map((v, i) => {
        const topIndex = bySource.value.map((x) => x.values[i]!).findLastIndex((x) => x > 0)
        return { value: v, itemStyle: { borderRadius: si === topIndex ? [4, 4, 0, 0] : 0 } }
      }),
    })),
  }
}

/* Single line: 2px, end dot ≥8px with a 2px surface ring, end label, crosshair */
function buildLine(t: VizTokens) {
  const c = baseChrome(t)
  const color = t.series[0]!
  const last = lastKnownIndex.value
  return {
    ...c,
    grid: { left: 32, right: 48, top: 16, bottom: 28 },
    tooltip: {
      ...c.tooltip,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: t.axis, width: 1, type: 'solid' } },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]!.dataIndex
        return tooltipBody(t, `Week of ${weeks.value[i]}`, [{ color, label: 'median hours to approval', value: ttaValues.value[i] == null ? 'nothing published' : `${ttaValues.value[i]}h` }])
      },
    },
    xAxis: { type: 'category', data: weeks.value, boundaryGap: false, axisLine: c.axisLine, axisTick: { show: false }, axisLabel: c.axisLabel },
    yAxis: { type: 'value', min: 0, axisLabel: { ...c.axisLabel, formatter: '{value}h' }, splitLine: c.splitLine, axisLine: { show: false } },
    series: [{
      type: 'line',
      connectNulls: true,
      data: ttaValues.value.map((v, i) => ({
        value: v ?? '-',
        symbolSize: v == null ? 0 : i === last ? 9 : 6,
        label: i === last ? { show: true, position: 'right', distance: 8, formatter: `${v}h`, color: t.ink1, fontSize: 12, fontWeight: 600, fontFamily: t.font } : { show: false },
      })),
      showSymbol: true,
      symbol: 'circle',
      lineStyle: { width: 2, color, cap: 'round', join: 'round' },
      itemStyle: { color, borderColor: t.surface, borderWidth: 2 },
      areaStyle: { color, opacity: 0.08 },
      emphasis: { disabled: true },
    }],
  }
}

/* Ranked horizontal bars, one hue (nominal teams: never a value ramp) */
function buildTeams(t: VizTokens) {
  const c = baseChrome(t)
  const rows = [...byTeam.value].reverse()
  return {
    ...c,
    grid: { left: 84, right: 32, top: 4, bottom: 4 },
    tooltip: {
      ...c.tooltip,
      trigger: 'item',
      formatter: (p: { name: string; value: number }) => tooltipBody(t, p.name, [{ color: t.series[0]!, label: 'decisions', value: String(p.value) }]),
    },
    xAxis: { type: 'value', show: false },
    yAxis: { type: 'category', data: rows.map((r) => r[0]), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { ...c.axisLabel, color: t.ink3, fontSize: 12 } },
    series: [{
      type: 'bar',
      barMaxWidth: 14,
      data: rows.map((r) => r[1]),
      itemStyle: { color: t.series[0], borderRadius: [0, 4, 4, 0] },
      emphasis: { itemStyle: { opacity: 0.85 } },
      label: { show: true, position: 'right', distance: 6, color: t.ink1, fontSize: 12, fontFamily: t.font, fontWeight: 500 },
    }],
  }
}

// Legend swatches follow the same live tokens as the marks
const tokens = useVizTokens()
const legend = computed(() => {
  const palette = tokens.value?.series ?? SERIES.light
  return SOURCES.map((s) => ({ label: s.label, color: palette[SOURCE_SLOT[s.key]!]! }))
})
</script>

<template>
  <div class="flex min-w-0 flex-col gap-6 px-4 pt-7 pb-8 sm:px-8">
    <UiPageHeader title="Analytics" description="How decisions move from conversation to published procedure." />
    <div class="-mt-3 flex flex-wrap items-center gap-2">
      <UiFilterPills v-model="range" label="Date range" :options="[{ value: '4', label: 'Last 4 weeks' }, { value: '8', label: 'Last 8 weeks' }]" />
      <UiFilters :state="filters" />
      <p v-if="filters.active" class="text-[12px] text-ink-4">{{ decisions.length }} of {{ sopee.decisions.value.length }} decisions · changes count when they came from these</p>
    </div>

    <div class="flex min-w-0 flex-col gap-3">
      <UiTray :icon="PhChartBar" title="Overview" :meta="`last ${n} weeks`">
        <UiFigures :figures="figures" />
      </UiTray>

      <div class="grid gap-3 xl:grid-cols-2">
        <VizChartCard
          title="Decisions detected per week"
          subtitle="By where the conversation happened"
          :legend="legend"
          :columns="['Week', ...SOURCES.map((s) => s.label), 'Total']"
          :rows="weeks.map((w, i) => [w, ...bySource.map((s) => s.values[i]!), bySource.reduce((a, s) => a + s.values[i]!, 0)])"
        >
          <VizChart :build="buildStack" :height="260" label="Stacked columns of decisions detected per week by source" />
        </VizChartCard>

        <VizChartCard
          title="Median hours from detection to approval"
          :subtitle="latestTta == null ? 'Nothing published in this range yet' : firstTta == null ? `${latestTta}h most recently` : firstTta === latestTta ? `Held at ${latestTta}h in this range` : `${firstTta}h to ${latestTta}h in this range`"
          :columns="['Week', 'Median hours']"
          :rows="weeks.map((w, i) => [w, ttaValues[i] ?? '—'])"
        >
          <VizChart :build="buildLine" :height="260" label="Line of median hours from detection to approval per week" />
        </VizChartCard>

        <VizChartCard
          class="xl:col-span-2"
          title="Decisions by impacted team"
          subtitle="A decision can affect more than one team"
          :columns="['Team', 'Decisions']"
          :rows="byTeam.map(([t, c]) => [t, c])"
        >
          <VizChart :build="buildTeams" :height="Math.max(160, byTeam.length * 30)" label="Ranked bars of decisions by impacted team" />
        </VizChartCard>
      </div>
    </div>
  </div>
</template>
