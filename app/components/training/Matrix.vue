<script setup lang="ts">
import { PhCalendarCheck, PhClockCounterClockwise, PhListChecks, PhUser, PhWarningCircle } from '@phosphor-icons/vue'
import type { PickerOption } from '~/components/ui/Picker.vue'
import { CELL_STATUSES, MATRIX_COLUMNS, cellStatus, dueState, matrixColumns, nextDue, personStatus, progressText, requiredDone, type MatrixPerson, type Progress, type TrainingMatrix } from '#shared/training'
import type { MemberRole } from '#shared/types/sopee'
import { initials } from '~/utils/workspace-map'

/** Everyone's training: one row per person, or a grid of people against trainings; a name opens that person's record */
const { matrix } = defineProps<{ matrix: TrainingMatrix }>()
const emit = defineEmits<{ open: [userId: string] }>()
const { calendarDay, shortDate, today } = useFormat()

const query = ref('')
const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return matrix.people.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.team ?? '').toLowerCase().includes(q))
})
const filters = useListFilters(searched, () => [
  { key: 'team', label: 'Team', values: (p: MatrixPerson) => [p.team || 'No team'] },
  { key: 'role', label: 'Access', choices: (Object.keys(ACCESS_ORDER) as MemberRole[]).map((a) => ({ value: a, label: ACCESS_LABEL[a] })), values: (p: MatrixPerson) => [p.role] },
  { key: 'status', label: 'Status', choices: CELL_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s]! })), values: (p: MatrixPerson) => [personStatus(p, today())] },
])
const rows = computed(() => filters.results as MatrixPerson[])

const LAYOUTS = ['list', 'grid'] as const
const layout = useQueryValue<(typeof LAYOUTS)[number]>('layout', 'list', LAYOUTS)
const layouts = [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Matrix' }]

const overdue = (p: MatrixPerson) => Object.values(p.cells).filter((c) => c.status === 'overdue').length
function due(p: MatrixPerson) {
  const day = nextDue(p)
  if (!day) return { text: 'Nothing due', tone: 'text-ink-5' }
  const state = dueState({ dueOn: day, status: 'in_progress' }, today())
  return { text: calendarDay(day), tone: state === 'overdue' ? 'text-bad' : state === 'due_soon' ? 'text-warn' : 'text-ink-3' }
}

// ── the grid ─────────────────────────────────────────────────────────────────────────────
const shown = ref<string[]>([])
watch(() => matrix.trainings.map((t) => t.id).join(), () => (shown.value = matrixColumns(matrix)), { immediate: true })
const columns = computed(() => matrix.trainings.filter((t) => shown.value.includes(t.id)))
const columnOptions = computed<PickerOption[]>(() => matrix.trainings.map((t) => {
  const full = shown.value.length >= MATRIX_COLUMNS && !shown.value.includes(t.id)
  return { value: t.id, label: t.title, disabled: full, hint: full ? `Up to ${MATRIX_COLUMNS} at a time` : undefined }
}))
const hidden = computed(() => matrix.trainings.length - columns.value.length)

function cellTitle(title: string, c: Progress | undefined) {
  const s = cellStatus(c, today())
  if (!c) return `${title}: not assigned`
  const parts = [`${title}: ${STATUS_LABEL[s]}`, `${progressText(c)} documents`]
  if (c.status === 'completed' && c.completedAt) parts.push(`done ${shortDate(c.completedAt)}`)
  else if (c.dueOn) parts.push(`due ${calendarDay(c.dueOn)}`)
  if (!c.required) parts.push('optional')
  return parts.join(' · ')
}
</script>

<template>
  <div class="flex flex-col">
    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search name or team" :width="240" class="max-sm:w-full!" />
      <UiFilters :state="filters" />
      <UiFilterPills v-model="layout" label="Show as" :options="layouts" class="max-sm:hidden" />
      <UiPicker v-if="layout === 'grid'" v-model="shown" :options="columnOptions" variant="field" label="Trainings shown" placeholder="Find a training" class="w-52! max-sm:hidden">
        <template #value><span class="truncate">{{ columns.length }} of {{ matrix.trainings.length }} trainings</span></template>
      </UiPicker>
      <template v-if="layout === 'grid' && hidden" #meta><span class="max-sm:hidden">{{ hidden }} hidden · the CSV has them all</span></template>
    </UiToolbar>

    <!-- One row per person; phones always get this -->
    <template v-if="rows.length">
      <div class="overflow-x-auto border-t-[0.5px] border-line" :class="layout === 'grid' && 'sm:hidden'">
        <table class="sp-table min-w-[820px]">
          <thead>
            <tr>
              <UiTh :icon="PhUser" class="w-full">Person</UiTh>
              <UiTh :icon="PhListChecks">Required done</UiTh>
              <UiTh :icon="PhWarningCircle" align="right">Overdue</UiTh>
              <UiTh :icon="PhCalendarCheck">Next due</UiTh>
              <UiTh :icon="PhClockCounterClockwise">Last active</UiTh>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in rows" :key="p.userId" class="cursor-pointer" :data-testid="`people-person-${p.userId}`" @click="emit('open', p.userId)">
              <td class="max-w-0 min-w-[260px] py-2">
                <button type="button" class="flex w-full min-w-0 items-center gap-2.5 text-left" :aria-label="`${p.name}: open their training record`" @click.stop="emit('open', p.userId)">
                  <UiAvatar :initials="initials(p.name || '?')" :size="24" />
                  <span class="min-w-0">
                    <span class="block truncate font-medium text-ink-1 hover:underline">{{ p.name }}</span>
                    <span class="block truncate text-[12px]/4 text-ink-4">{{ p.team || 'No team' }} · {{ ACCESS_LABEL[p.role] }}</span>
                  </span>
                </button>
              </td>
              <td class="w-44">
                <span v-if="requiredDone(p).total" class="flex items-center gap-2.5">
                  <UiMeter :value="requiredDone(p).done / requiredDone(p).total" :text="`${requiredDone(p).done} of ${requiredDone(p).total} required trainings done`" class="w-20" />
                  <span class="font-mono text-[12px] whitespace-nowrap text-ink-3">{{ requiredDone(p).done }} of {{ requiredDone(p).total }}</span>
                </span>
                <span v-else class="text-ink-5">None required</span>
              </td>
              <td class="text-right whitespace-nowrap">
                <UiPill v-if="overdue(p)" tone="bad">{{ overdue(p) }} overdue</UiPill>
                <span v-else class="text-ink-5">None</span>
              </td>
              <td class="whitespace-nowrap" :class="due(p).tone">{{ due(p).text }}</td>
              <td class="whitespace-nowrap text-ink-3">{{ p.lastActiveAt ? shortDate(p.lastActiveAt) : 'Not yet' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <template v-if="layout === 'grid'">
        <ul class="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-3 text-[12px] text-ink-3 max-sm:hidden" aria-label="What each mark means">
          <li v-for="s in CELL_STATUSES" :key="s" class="flex items-center gap-1.5"><UiStatusPill :status="s" bare decorative /> {{ STATUS_LABEL[s] }}</li>
        </ul>
        <div v-if="!matrix.trainings.length" class="border-t-[0.5px] border-line px-5 py-8 text-center text-[13px] text-ink-4 max-sm:hidden">Published trainings show here, with how each person is getting on.</div>
        <div v-else class="max-h-[calc(100dvh-15rem)] overflow-auto border-t-[0.5px] border-line max-sm:hidden">
          <table class="sp-table sp-table-frozen">
            <thead>
              <tr>
                <UiTh :icon="PhUser" class="min-w-[220px]">Person</UiTh>
                <UiTh :icon="PhListChecks">Required done</UiTh>
                <th v-for="t in columns" :key="t.id" scope="col" class="max-w-[140px] min-w-[96px]" :title="t.title">
                  <NuxtLink :to="`/training/${t.id}/manage?tab=people`" class="block truncate hover:underline">{{ t.title }}</NuxtLink>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in rows" :key="p.userId" :data-testid="`matrix-person-${p.userId}`">
                <th scope="row" class="py-2 font-normal">
                  <button type="button" class="flex w-full min-w-0 items-center gap-2.5 text-left" :aria-label="`${p.name}: open their training record`" @click="emit('open', p.userId)">
                    <UiAvatar :initials="initials(p.name || '?')" :size="24" />
                    <span class="min-w-0">
                      <span class="block truncate font-medium text-ink-1 hover:underline">{{ p.name }}</span>
                      <span class="block truncate text-[12px]/4 text-ink-4">{{ p.team || 'No team' }} · {{ ACCESS_LABEL[p.role] }}</span>
                    </span>
                  </button>
                </th>
                <td class="font-mono text-[12px] whitespace-nowrap text-ink-3">
                  <template v-if="requiredDone(p).total">{{ requiredDone(p).done }} of {{ requiredDone(p).total }}</template>
                  <span v-else class="text-ink-5">—</span>
                </td>
                <td v-for="t in columns" :key="t.id" class="text-center" :title="cellTitle(t.title, p.cells[t.id])">
                  <UiStatusPill :status="cellStatus(p.cells[t.id], today())" bare />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>
    <p v-else class="border-t-[0.5px] border-line px-5 py-8 text-center text-[13px] text-ink-4">Nobody matches. Try another filter or search.</p>
  </div>
</template>
