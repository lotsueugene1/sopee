<script setup lang="ts">
import { PhCalendarCheck, PhCheckCircle, PhClock, PhListChecks, PhSealCheck, PhUser } from '@phosphor-icons/vue'
import { PROGRESS_LABEL, byUrgency, dueState, progressText, type ProgressStatus, type TrainingPerson } from '#shared/training'
import { initials } from '~/utils/workspace-map'

/** Who a training is assigned to and how each is getting on, most urgent first */
const { people } = defineProps<{ people: TrainingPerson[] }>()
const emit = defineEmits<{ open: [userId: string] }>()
const { calendarDay, shortDate, today } = useFormat()

const VIEWS = ['all', 'overdue', 'not_started', 'in_progress', 'completed'] as const
type View = (typeof VIEWS)[number]
const view = ref<View>('all')
const query = ref('')
const options = computed(() => VIEWS.map((v) => ({ value: v, label: v === 'all' ? 'All' : PROGRESS_LABEL[v as ProgressStatus], count: v === 'all' ? people.length : people.filter((p) => p.status === v).length })))
const rows = computed(() => {
  const q = query.value.trim().toLowerCase()
  return people
    .filter((p) => view.value === 'all' || p.status === view.value)
    .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.team ?? '').toLowerCase().includes(q))
    .sort(byUrgency(today()))
})
function due(p: TrainingPerson) {
  if (!p.dueOn) return { text: 'No due date', tone: 'text-ink-5' }
  const state = dueState(p, today())
  return { text: calendarDay(p.dueOn), tone: state === 'overdue' ? 'text-bad' : state === 'due_soon' ? 'text-warn' : 'text-ink-3' }
}
</script>

<template>
  <div class="flex flex-col">
    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search name or team" :width="240" class="max-sm:w-full!" />
      <UiFilterPills v-model="view" label="Show" :options="options" />
    </UiToolbar>
    <div v-if="rows.length" class="overflow-x-auto border-t-[0.5px] border-line">
      <table class="sp-table min-w-[820px]">
        <thead>
          <tr>
            <UiTh :icon="PhUser" class="w-full">Person</UiTh>
            <UiTh :icon="PhSealCheck">Status</UiTh>
            <UiTh :icon="PhListChecks">Progress</UiTh>
            <UiTh :icon="PhClock">Assigned</UiTh>
            <UiTh :icon="PhCalendarCheck">Due</UiTh>
            <UiTh :icon="PhCheckCircle">Completed</UiTh>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in rows" :key="p.userId" :data-testid="`training-person-${p.userId}`">
            <td class="max-w-0 min-w-[240px] py-2">
              <component
                :is="p.member ? 'button' : 'span'" :type="p.member ? 'button' : undefined" class="flex w-full min-w-0 items-center gap-2.5 text-left"
                :aria-label="p.member ? `${p.name}: open their training record` : undefined" @click="p.member && emit('open', p.userId)"
              >
                <UiAvatar :initials="initials(p.name || '?')" :size="24" />
                <span class="min-w-0">
                  <span class="block truncate font-medium text-ink-1" :class="p.member && 'hover:underline'">{{ p.name || 'Someone who left' }}</span>
                  <span class="block truncate text-[12px]/4 text-ink-4">
                    <template v-if="!p.member">Left the workspace</template>
                    <template v-else>{{ p.team || 'No team' }}</template>
                    <template v-if="!p.required"> · Optional</template>
                  </span>
                </span>
              </component>
            </td>
            <td class="whitespace-nowrap"><UiStatusPill :status="p.status" /></td>
            <td class="w-44">
              <span class="flex items-center gap-2.5">
                <UiMeter :value="p.total ? p.done / p.total : 0" :text="`${progressText(p)} documents read`" class="w-20" />
                <span class="font-mono text-[12px] whitespace-nowrap text-ink-3">{{ progressText(p) }}</span>
              </span>
            </td>
            <td class="whitespace-nowrap text-ink-3">{{ shortDate(p.assignedAt) }}</td>
            <td class="whitespace-nowrap" :class="due(p).tone">{{ due(p).text }}</td>
            <td class="whitespace-nowrap text-ink-3">{{ p.completedAt ? shortDate(p.completedAt) : '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="border-t-[0.5px] border-line px-5 py-8 text-center text-[13px] text-ink-4">{{ people.length ? 'Nobody matches. Try another filter or search.' : 'Nobody is assigned yet.' }}</p>
  </div>
</template>
