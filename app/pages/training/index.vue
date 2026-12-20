<script setup lang="ts">
import { PhCalendarCheck, PhChartBar, PhCheckCircle, PhClock, PhGraduationCap, PhListChecks, PhSealCheck, PhUser, PhUsers, PhUsersThree, PhWarningCircle } from '@phosphor-icons/vue'
import { Award, Download, Plus } from 'lucide-vue-next'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import type { Figure } from '~/components/ui/Figures.vue'
import { byUrgency, dueDaysText, dueState, progressText, type MyTraining, type TrainingMatrix, type TrainingSummary } from '#shared/training'
import { initials } from '~/utils/workspace-map'

definePageMeta({ crumbs: [{ label: 'Training' }] })
useHead({ title: 'Training · Sopee' })

const sopee = useSopee()
const { canEdit } = sopee
const training = useTraining()
const { calendarDay, shortDate, today } = useFormat()
const { notify } = useToast()
async function downloadCertificate(id: string) {
  const r = await training.downloadCertificate(id)
  if (r.error) notify(r.error)
}

const TABS = ['mine', 'all', 'people', 'reports'] as const
const asked = useQueryValue<(typeof TABS)[number]>('tab', 'mine', TABS)
const tab = computed({ get: () => (canEdit.value ? asked.value : 'mine'), set: (v) => { asked.value = v } })

// ── your training ─────────────────────────────────────────────────────────────────────────
const mineError = ref<string | null>(null)
async function loadMine() {
  mineError.value = await training.loadMine(true)
}
watch(() => sopee.orgId.value, loadMine, { immediate: true })

const MINE_VIEWS = ['todo', 'completed', 'optional'] as const
type MineView = (typeof MINE_VIEWS)[number]
const mineView = useQueryValue<MineView>('show', 'todo', MINE_VIEWS)
const inView: Record<MineView, (t: MyTraining) => boolean> = {
  todo: (t) => t.required && t.status !== 'completed',
  completed: (t) => t.status === 'completed',
  optional: (t) => !t.required && t.status !== 'completed',
}
const mine = computed(() => training.mine.value ?? [])
const mineRows = computed(() => mine.value.filter(inView[mineView.value]).sort(byUrgency(today())))
const mineOptions = computed(() => MINE_VIEWS.map((v) => ({ value: v, label: { todo: 'To do', completed: 'Completed', optional: 'Optional' }[v], count: mine.value.filter(inView[v]).length })))
const figures = computed<Figure[]>(() => {
  const open = mine.value.filter((t) => t.status !== 'completed')
  const done = mine.value.length - open.length
  const share = mine.value.length ? Math.round((done / mine.value.length) * 100) : 0
  return [
    { label: 'Overdue', value: open.filter((t) => dueState(t, today()) === 'overdue').length, note: 'Past their due date', icon: PhWarningCircle },
    { label: 'Due soon', value: open.filter((t) => dueState(t, today()) === 'due_soon').length, note: 'Due within 7 days', icon: PhClock },
    { label: 'Completed', value: done, note: `Of ${mine.value.length} assigned to you`, icon: PhCheckCircle },
    { label: 'Complete', value: share, suffix: '%', note: 'Of your training', icon: PhListChecks },
  ]
})
function due(t: { dueOn: string | null; status: MyTraining['status'] }) {
  if (!t.dueOn) return { text: 'No due date', tone: 'text-ink-5' }
  const state = dueState(t, today())
  return { text: calendarDay(t.dueOn), tone: state === 'overdue' ? 'text-bad' : state === 'due_soon' ? 'text-warn' : 'text-ink-3' }
}

// ── every training ────────────────────────────────────────────────────────────────────────
const all = ref<TrainingSummary[] | null>(null)
const allError = ref<string | null>(null)
async function loadAll() {
  if (!canEdit.value) return
  const r = await training.loadAll()
  allError.value = r.error
  if (r.rows) all.value = r.rows
}
watch(() => [sopee.orgId.value, tab.value], () => tab.value === 'all' && loadAll(), { immediate: true })

const ALL_VIEWS = ['all', 'drafts', 'archived'] as const
type AllView = (typeof ALL_VIEWS)[number]
const allView = useQueryValue<AllView>('view', 'all', ALL_VIEWS)
const query = ref('')
const inAll: Record<AllView, (t: TrainingSummary) => boolean> = {
  all: (t) => t.status !== 'archived',
  drafts: (t) => t.status === 'draft',
  archived: (t) => t.status === 'archived',
}
const allRows = computed(() => {
  const q = query.value.trim().toLowerCase()
  return (all.value ?? []).filter(inAll[allView.value]).filter((t) => !q || t.title.toLowerCase().includes(q) || (t.owner?.name ?? '').toLowerCase().includes(q))
})
const allOptions = computed(() => ALL_VIEWS.map((v) => ({ value: v, label: { all: 'All', drafts: 'Drafts', archived: 'Archived' }[v], count: (all.value ?? []).filter(inAll[v]).length })))

// ── everyone's progress ───────────────────────────────────────────────────────────────────
const matrix = ref<TrainingMatrix | null>(null)
const matrixError = ref<string | null>(null)
async function loadMatrix() {
  if (!canEdit.value) return
  const r = await training.loadMatrix()
  matrixError.value = r.error
  if (r.matrix) matrix.value = r.matrix
}
watch(() => [sopee.orgId.value, tab.value], () => (tab.value === 'people' || tab.value === 'reports') && loadMatrix(), { immediate: true })
const person = ref<string | null>(null)
watch(person, (now, was) => was && !now && loadMatrix())

const exporting = ref(false)
async function exportReport() {
  exporting.value = true
  try {
    await downloadFile(`/api/trainings/report?orgId=${sopee.orgId.value}`)
  } catch (e) {
    notify(apiError(e, 'Could not export the report.'))
  } finally {
    exporting.value = false
  }
}

const creating = ref(false)
</script>

<template>
  <div class="flex min-h-full min-w-0">
  <div class="flex min-w-0 flex-1 flex-col">
    <UiPageHeader title="Training" class="px-5 pt-5">
      <template v-if="canEdit" #actions>
        <UiButton v-if="tab === 'people'" :disabled="exporting || !matrix" title="Each person and training they were given, with progress, dates and best quiz scores" @click="exportReport">
          <Download aria-hidden="true" /> {{ exporting ? 'Exporting…' : 'Export CSV' }}
        </UiButton>
        <UiButton variant="primary" @click="creating = true"><Plus aria-hidden="true" /> New training</UiButton>
      </template>
    </UiPageHeader>

    <TabsRoot v-model="tab" class="flex flex-1 flex-col">
      <div v-if="canEdit" class="border-b-[0.5px] border-line px-5">
        <TabsList class="sp-tabs border-b-0" aria-label="Training views">
          <TabsTrigger value="mine" class="sp-tab"><PhUser :size="15" weight="fill" aria-hidden="true" /> Your training <span v-if="training.open.value" class="font-mono text-[11.5px] text-ink-4">{{ training.open.value }}</span></TabsTrigger>
          <TabsTrigger value="all" class="sp-tab"><PhGraduationCap :size="15" weight="fill" aria-hidden="true" /> All trainings</TabsTrigger>
          <TabsTrigger value="people" class="sp-tab"><PhUsersThree :size="15" weight="fill" aria-hidden="true" /> People</TabsTrigger>
          <TabsTrigger value="reports" class="sp-tab"><PhChartBar :size="15" weight="fill" aria-hidden="true" /> Reports</TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="mine" class="flex flex-1 flex-col">
        <div class="mx-5 my-4 overflow-hidden rounded-xl bg-surface-card ring-[0.5px] ring-line-card">
          <UiFigures :figures="figures" />
        </div>
        <UiToolbar>
          <UiFilterPills v-model="mineView" label="Show" :options="mineOptions" />
        </UiToolbar>
        <p v-if="mineError" role="alert" class="mx-5 mb-3 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
          {{ mineError }} <UiButton size="sm" @click="loadMine">Try again</UiButton>
        </p>
        <UiSkeleton v-if="!training.mine.value && !mineError" shape="table" :columns="4" wide="min-w-[720px]" label="Loading your training…" class="border-t-[0.5px] border-line" />
        <div v-else-if="mineRows.length" class="overflow-x-auto border-t-[0.5px] border-line">
          <table class="sp-table min-w-[720px]">
            <thead>
              <tr>
                <UiTh :icon="PhGraduationCap" class="w-full">Training</UiTh>
                <UiTh :icon="PhCalendarCheck">Due</UiTh>
                <UiTh :icon="PhSealCheck">Status</UiTh>
                <UiTh :icon="PhListChecks">Progress</UiTh>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in mineRows" :key="t.id" class="cursor-pointer" @click="navigateTo(`/training/${t.id}`)">
                <td class="max-w-0 min-w-[280px] py-2">
                  <NuxtLink :to="`/training/${t.id}`" class="block truncate font-medium text-ink-1 hover:underline" @click.stop>{{ t.title }}</NuxtLink>
                  <span class="block truncate text-[12px]/4 text-ink-4">{{ t.total }} {{ t.total === 1 ? 'document' : 'documents' }}<template v-if="!t.required"> · Optional</template><template v-if="t.owner"> · {{ t.owner.name }}</template></span>
                </td>
                <td class="whitespace-nowrap" :class="due(t).tone">{{ t.status === 'completed' && t.completedAt ? `Done ${shortDate(t.completedAt)}` : due(t).text }}</td>
                <td class="whitespace-nowrap">
                  <span class="flex items-center gap-1">
                    <UiStatusPill :status="t.status" />
                    <UiButton
                      v-if="t.certificateId" size="sm" variant="ghost" icon title="Download certificate"
                      :aria-label="`Download the certificate for ${t.title}`" @click.stop="downloadCertificate(t.certificateId)"
                    ><Award aria-hidden="true" /></UiButton>
                  </span>
                </td>
                <td class="w-44">
                  <span class="flex items-center gap-2.5">
                    <UiMeter :value="t.total ? t.done / t.total : 0" :text="`${progressText(t)} documents read`" class="w-20" />
                    <span class="font-mono text-[12px] whitespace-nowrap text-ink-3">{{ progressText(t) }}</span>
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <UiEmpty
          v-else-if="training.mine.value" class="border-t-[0.5px] border-line"
          :title="mineView === 'todo' ? 'You’re all caught up' : mineView === 'completed' ? 'Nothing completed yet' : 'No optional training'"
          :body="mineView === 'todo' ? 'Training assigned to you shows up here, with when it’s due.' : mineView === 'completed' ? 'Training you finish shows up here.' : 'Training you may take but don’t have to shows up here.'"
        >
          <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
        </UiEmpty>
      </TabsContent>

      <TabsContent v-if="canEdit" value="all" class="flex flex-1 flex-col">
        <UiToolbar>
          <UiSearch v-model="query" placeholder="Search title or owner" :width="260" class="max-sm:w-full!" />
          <UiFilterPills v-model="allView" label="Show" :options="allOptions" />
        </UiToolbar>
        <p v-if="allError" role="alert" class="mx-5 mb-3 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
          {{ allError }} <UiButton size="sm" @click="loadAll">Try again</UiButton>
        </p>
        <UiSkeleton v-if="!all && !allError" shape="table" :columns="6" wide="min-w-[900px]" label="Loading the trainings…" class="border-t-[0.5px] border-line" />
        <div v-else-if="allRows.length" class="overflow-x-auto border-t-[0.5px] border-line">
          <table class="sp-table min-w-[900px]">
            <thead>
              <tr>
                <UiTh :icon="PhGraduationCap" class="w-full">Training</UiTh>
                <UiTh :icon="PhSealCheck">Status</UiTh>
                <UiTh :icon="PhUser">Owner</UiTh>
                <UiTh :icon="PhUsers" align="right">Assigned</UiTh>
                <UiTh :icon="PhCheckCircle">Completed</UiTh>
                <UiTh :icon="PhWarningCircle" align="right">Overdue</UiTh>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in allRows" :key="t.id" class="cursor-pointer" @click="navigateTo(`/training/${t.id}/manage`)">
                <td class="max-w-0 min-w-[300px] py-2">
                  <NuxtLink :to="`/training/${t.id}/manage`" class="block truncate font-medium text-ink-1 hover:underline" @click.stop>{{ t.title }}</NuxtLink>
                  <span class="block truncate text-[12px]/4 text-ink-4">{{ t.steps }} {{ t.steps === 1 ? 'document' : 'documents' }} · {{ dueDaysText(t.dueDays) }}</span>
                </td>
                <td class="whitespace-nowrap"><UiStatusPill :status="t.status" /></td>
                <td class="whitespace-nowrap">
                  <span v-if="t.owner" class="flex items-center gap-2"><UiAvatar :initials="initials(t.owner.name)" :size="20" /> {{ t.owner.name }}</span>
                  <span v-else class="text-ink-5">No owner</span>
                </td>
                <td class="text-right font-mono text-[12px] whitespace-nowrap text-ink-3">{{ t.status === 'draft' ? '—' : t.assigned }}</td>
                <td class="w-44">
                  <span v-if="t.assigned" class="flex items-center gap-2.5">
                    <UiMeter :value="t.completed / t.assigned" :text="`${t.completed} of ${t.assigned} completed`" class="w-20" />
                    <span class="font-mono text-[12px] whitespace-nowrap text-ink-3">{{ t.completed }} of {{ t.assigned }}</span>
                  </span>
                  <span v-else class="text-ink-5">—</span>
                </td>
                <td class="text-right whitespace-nowrap">
                  <UiPill v-if="t.overdue" tone="bad">{{ t.overdue }} overdue</UiPill>
                  <span v-else class="text-ink-5">None</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <UiEmpty
          v-else-if="all" class="border-t-[0.5px] border-line"
          :title="!(all ?? []).length ? 'No trainings yet' : allView === 'drafts' ? 'No drafts' : allView === 'archived' ? 'Nothing archived' : 'No trainings match'"
          :body="!(all ?? []).length ? 'Put published documents in order, then assign them to everyone, a role, a team or people, with a due date.' : 'Try another filter or search.'"
        >
          <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
          <UiButton v-if="!(all ?? []).length" variant="primary" @click="creating = true"><Plus aria-hidden="true" /> New training</UiButton>
        </UiEmpty>
      </TabsContent>

      <TabsContent v-if="canEdit" value="people" class="flex flex-1 flex-col">
        <p v-if="matrixError" role="alert" class="mx-5 my-3 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
          {{ matrixError }} <UiButton size="sm" @click="loadMatrix">Try again</UiButton>
        </p>
        <UiSkeleton v-if="!matrix && !matrixError" shape="table" :columns="6" wide="min-w-[900px]" label="Loading everyone’s training…" class="border-t-[0.5px] border-line" />
        <TrainingMatrix v-else-if="matrix" :matrix="matrix" @open="person = $event" />
      </TabsContent>

      <TabsContent v-if="canEdit" value="reports" class="flex flex-1 flex-col">
        <p v-if="matrixError" role="alert" class="mx-5 my-3 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
          {{ matrixError }} <UiButton size="sm" @click="loadMatrix">Try again</UiButton>
        </p>
        <UiSkeleton v-if="!matrix && !matrixError" shape="figures" charts pairs label="Loading the reports…" class="px-5 pt-4" />
        <TrainingReports v-else-if="matrix" :matrix="matrix" />
      </TabsContent>
    </TabsRoot>
    <TrainingNewDialog v-if="canEdit" v-model:open="creating" />
  </div>
  <TrainingPersonPanel v-if="canEdit" v-model:user="person" />
  </div>
</template>
