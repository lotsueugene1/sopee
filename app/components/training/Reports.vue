<script setup lang="ts">
import { PhChartBar, PhCheckCircle, PhExam, PhTimer, PhWarningCircle } from '@phosphor-icons/vue'
import type { Figure } from '~/components/ui/Figures.vue'
import type { VizTokens } from '~/composables/useVizTokens'
import { daysToFinish, median, requiredDone, type TrainingInsights, type TrainingMatrix } from '#shared/training'

/** How training is going across the workspace, from the grid's figures and the quiz attempts in the range */
const { matrix } = defineProps<{ matrix: TrainingMatrix }>()
const sopee = useSopee()

const range = ref('8')
const n = computed(() => Number(range.value))
const starts = computed(() => weekStarts(n.value))
const since = computed(() => starts.value[0]!.toISOString())
const weeks = computed(() => starts.value.map(weekLabel))

const insights = ref<TrainingInsights | null>(null)
const error = ref<string | null>(null)
async function load() {
  error.value = null
  try {
    insights.value = await api<TrainingInsights>(`/api/trainings/insights?orgId=${sopee.orgId.value}&since=${encodeURIComponent(since.value)}`)
  } catch (e) {
    error.value = apiError(e, 'Couldn’t load the reports.')
  }
}
watch(() => [sopee.orgId.value, since.value], load, { immediate: true })

const cells = computed(() => matrix.people.flatMap((p) => Object.values(p.cells)))
const required = computed(() => cells.value.filter((c) => c.required))
const share = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0)
const completedPerWeek = computed(() => {
  const bounds = [...starts.value.map((d) => d.getTime()), Infinity]
  return starts.value.map((_, i) => cells.value.filter((c) => c.completedAt && Date.parse(c.completedAt) >= bounds[i]! && Date.parse(c.completedAt) < bounds[i + 1]!).length)
})
const completedInRange = computed(() => completedPerWeek.value.reduce((a, b) => a + b, 0))
const days = computed(() => daysToFinish(matrix.people, since.value))
const middleDays = computed(() => median(days.value))

const figures = computed<Figure[]>(() => {
  const done = required.value.filter((c) => c.status === 'completed').length
  const overdue = cells.value.filter((c) => c.status === 'overdue').length
  return [
    { label: 'Complete', value: share(done, required.value.length), suffix: '%', icon: PhCheckCircle, note: required.value.length ? `${done} of ${required.value.length} required` : 'Nothing required yet' },
    { label: 'Overdue', value: overdue, icon: PhWarningCircle, note: 'Past their due date', dot: overdue ? 'bg-bad' : '' },
    {
      label: 'Average quiz score', value: insights.value?.averageScore ?? '—', suffix: insights.value?.averageScore == null ? '' : '%', icon: PhExam,
      note: insights.value?.attempts ? `Across ${insights.value.attempts} ${insights.value.attempts === 1 ? 'attempt' : 'attempts'}` : 'No quiz taken in this range',
    },
    {
      label: 'Days for new people to finish', value: middleDays.value == null ? '—' : Math.round(middleDays.value), suffix: middleDays.value == null ? '' : 'median', icon: PhTimer,
      note: days.value.length ? `${days.value.length} who joined in this range` : 'Nobody who joined in this range has finished',
    },
  ]
})

const byPerson = computed(() => matrix.people
  .map((p) => ({ name: p.name, ...requiredDone(p) }))
  .filter((p) => p.total)
  .map((p) => ({ label: p.name, value: share(p.done, p.total), done: p.done, total: p.total }))
  .sort((a, b) => a.value - b.value || a.label.localeCompare(b.label)))
const byTeam = computed(() => {
  const teams = new Map<string, { done: number; total: number }>()
  for (const p of matrix.people) {
    const r = requiredDone(p)
    if (!r.total) continue
    const t = teams.get(p.team || 'No team') ?? { done: 0, total: 0 }
    teams.set(p.team || 'No team', { done: t.done + r.done, total: t.total + r.total })
  }
  return [...teams].map(([label, t]) => ({ label, value: share(t.done, t.total), done: t.done, total: t.total })).sort((a, b) => a.value - b.value || a.label.localeCompare(b.label))
})

const buildWeeks = (t: VizTokens) => columnChart(t, {
  labels: weeks.value,
  series: [{ label: 'completed', color: t.series[0]!, values: completedPerWeek.value }],
  heading: (i) => `Week of ${weeks.value[i]}`,
})

// Lowest first, one hue: people and teams are categories, never a value ramp
function buildRanked(rows: { label: string; value: number }[]) {
  return (t: VizTokens) => {
    const c = baseChrome(t)
    const shown = [...rows].reverse()
    return {
      ...c,
      grid: { left: 120, right: 44, top: 4, bottom: 4 },
      tooltip: { ...c.tooltip, trigger: 'item', formatter: (p: { name: string; value: number }) => tooltipBody(t, p.name, [{ color: t.series[0]!, label: 'complete', value: `${p.value}%` }]) },
      xAxis: { type: 'value', show: false, max: 100 },
      yAxis: { type: 'category', data: shown.map((r) => r.label), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { ...c.axisLabel, color: t.ink3, fontSize: 12, width: 108, overflow: 'truncate' } },
      series: [{
        type: 'bar', barMaxWidth: 14, data: shown.map((r) => r.value),
        itemStyle: { color: t.series[0], borderRadius: [0, 4, 4, 0] }, emphasis: { itemStyle: { opacity: 0.85 } },
        label: { show: true, position: 'right', distance: 6, color: t.ink1, fontSize: 12, fontFamily: t.font, fontWeight: 500, formatter: '{c}%' },
      }],
    }
  }
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3 px-5 pt-4 pb-8">
    <div class="flex flex-wrap items-center gap-2">
      <UiFilterPills v-model="range" label="Date range" :options="[{ value: '4', label: 'Last 4 weeks' }, { value: '8', label: 'Last 8 weeks' }]" />
    </div>
    <p v-if="error" role="alert" class="flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
      {{ error }} <UiButton size="sm" @click="load">Try again</UiButton>
    </p>
    <UiTray :icon="PhChartBar" title="Overview" :meta="`last ${n} weeks`">
      <UiFigures :figures="figures" />
    </UiTray>
    <div class="grid gap-3 xl:grid-cols-2">
      <VizChartCard
        title="Training completed per week" :subtitle="`${completedInRange} completed in the last ${n} weeks`"
        :columns="['Week', 'Completed']" :rows="weeks.map((w, i) => [w, completedPerWeek[i]!])"
      >
        <VizChart :build="buildWeeks" :height="260" label="Columns of training completed per week" />
      </VizChartCard>
      <VizChartCard title="Complete by team" subtitle="Required training finished, lowest first" :columns="['Team', 'Complete', 'Done']" :rows="byTeam.map((r) => [r.label, `${r.value}%`, `${r.done} of ${r.total}`])">
        <VizChart :build="buildRanked(byTeam)" :height="Math.max(160, byTeam.length * 30)" label="Ranked bars of required training complete by team" />
      </VizChartCard>
      <VizChartCard
        class="xl:col-span-2" title="Complete by person" subtitle="Required training finished, lowest first"
        :columns="['Person', 'Complete', 'Done']" :rows="byPerson.map((r) => [r.label, `${r.value}%`, `${r.done} of ${r.total}`])"
      >
        <VizChart :build="buildRanked(byPerson)" :height="Math.max(160, byPerson.length * 30)" label="Ranked bars of required training complete by person" />
      </VizChartCard>
    </div>
    <UiTray :icon="PhExam" title="Most missed questions" :meta="`last ${n} weeks`">
      <UiSkeleton v-if="!insights && !error" shape="lines" label="Loading the questions…" class="p-4" />
      <p v-else-if="!insights?.missed.length" class="px-4 py-6 text-center text-[13px] text-ink-4">Questions people get wrong show here, so you can see where a document may need to be clearer.</p>
      <div v-else class="overflow-x-auto">
        <table class="sp-table min-w-[640px]">
          <thead><tr><UiTh class="w-full">Question</UiTh><UiTh>Document</UiTh><UiTh align="right">Wrong</UiTh></tr></thead>
          <tbody>
            <tr v-for="m in insights.missed" :key="`${m.trainingId}:${m.questionId}`">
              <td class="max-w-0 min-w-[280px] py-2">
                <NuxtLink :to="`/training/${m.trainingId}/${m.documentNumber}/quiz/edit`" class="block truncate text-ink-1 hover:underline">{{ m.prompt }}</NuxtLink>
                <span class="block truncate text-[12px]/4 text-ink-4">{{ m.trainingTitle }}</span>
              </td>
              <td class="whitespace-nowrap"><span class="font-mono text-[12px] text-ink-4">{{ m.documentNumber }}</span> {{ m.documentTitle }}</td>
              <td class="text-right whitespace-nowrap"><span class="font-mono text-[12px] text-ink-1">{{ Math.round((m.wrong / m.answered) * 100) }}%</span> <span class="text-[12px] text-ink-4">of {{ m.answered }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </UiTray>
  </div>
</template>
