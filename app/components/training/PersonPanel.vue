<script setup lang="ts">
import { PhGraduationCap } from '@phosphor-icons/vue'
import { attemptsLeft, progressText, type PersonStep, type PersonTraining, type TrainingPersonRecord } from '#shared/training'
import { initials } from '~/utils/workspace-map'

/** One person's training: each assignment, each document's read date and quiz attempts, and more attempts given from here */
const userId = defineModel<string | null>('user', { default: null })
const training = useTraining()
const { calendarDay, shortDate } = useFormat()
const { notify } = useToast()
const open = computed({ get: () => !!userId.value, set: (v) => { if (!v) userId.value = null } })

const record = ref<TrainingPersonRecord | null>(null)
const error = ref<string | null>(null)
async function load() {
  const id = userId.value
  if (!id) return
  if (record.value?.userId !== id) record.value = null
  error.value = null
  const r = await training.loadPerson(id)
  if (userId.value !== id) return
  error.value = r.error
  record.value = r.record
}
watch(userId, load, { immediate: true })

const best = (s: PersonStep) => (s.quiz?.attempts.length ? Math.max(...s.quiz.attempts.map((a) => a.score)) : null)
const passed = (s: PersonStep) => !!s.quiz?.attempts.some((a) => a.passed)
const left = (s: PersonStep) => (s.quiz ? attemptsLeft(s.quiz, s.quiz.attempts.length) : null)
function took(a: { startedAt: string; submittedAt: string }) {
  const minutes = Math.round((Date.parse(a.submittedAt) - Date.parse(a.startedAt)) / 60_000)
  return minutes < 1 ? 'under a minute' : `${minutes} min`
}

const reminding = ref<PersonTraining | null>(null)
const remindingOpen = computed({ get: () => !!reminding.value, set: (v) => { if (!v) reminding.value = null } })
const mayRemind = (t: PersonTraining) => t.manage && t.status !== 'completed' && !!record.value?.member && record.value.userId !== useSopee().me.value?.id

const giving = ref<{ training: PersonTraining; step: PersonStep } | null>(null)
const givingOpen = computed({ get: () => !!giving.value, set: (v) => { if (!v) giving.value = null } })
const count = ref(['1'])
const busy = ref(false)
const giveError = ref<string | null>(null)
function startGiving(t: PersonTraining, s: PersonStep) {
  count.value = ['1']
  giveError.value = null
  giving.value = { training: t, step: s }
}
async function give() {
  if (!giving.value || !userId.value) return
  busy.value = true
  const r = await training.allow(giving.value.training.id, giving.value.step.documentId, userId.value, Number(count.value[0]))
  busy.value = false
  if (r.error) return (giveError.value = r.error)
  const n = Number(count.value[0])
  notify(`${record.value?.name ?? 'They'} can take the ${giving.value.step.number} quiz ${n === 1 ? 'once more' : `${n} more times`}`)
  giving.value = null
  await load()
}
</script>

<template>
  <UiSidePanel v-model:open="open" :title="record?.name ?? 'Training record'" :icon="PhGraduationCap" data-testid="person-panel">
    <p v-if="error" role="alert" class="m-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
      {{ error }} <UiButton size="sm" @click="load">Try again</UiButton>
    </p>
    <UiSkeleton v-else-if="!record" shape="lines" label="Loading their training…" class="p-4" />
    <template v-else>
      <div class="flex items-center gap-3 border-b-[0.5px] border-line px-4 py-4">
        <UiAvatar :initials="initials(record.name || '?')" :size="32" />
        <div class="min-w-0 text-[12.5px]/5 text-ink-3">
          <p v-if="!record.member">Left the workspace</p>
          <template v-else>
            <p class="truncate">{{ record.team || 'No team' }}<template v-if="record.role"> · {{ ACCESS_LABEL[record.role] }}</template></p>
            <p v-if="record.joinedAt">Joined {{ calendarDay(record.joinedAt.slice(0, 10)) }}</p>
          </template>
        </div>
      </div>
      <p v-if="!record.trainings.length" class="px-4 py-8 text-center text-[13px] text-ink-4">Nothing is assigned to them.</p>
      <UiTray v-for="t in record.trainings" :key="t.id" flat :title="t.title" :meta="`${progressText(t)} done`">
        <div class="flex flex-col gap-3 px-4 pb-4">
          <div class="flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
            <UiStatusPill :status="t.status" />
            <span v-if="t.status === 'completed' && t.completedAt">Done {{ shortDate(t.completedAt) }}</span>
            <span v-else-if="t.dueOn">Due {{ calendarDay(t.dueOn) }}</span>
            <span v-if="!t.required">· Optional</span>
            <UiButton v-if="mayRemind(t)" size="sm" class="ml-auto" @click="reminding = t">Remind</UiButton>
          </div>
          <UiMeter :value="t.total ? t.done / t.total : 0" :text="`${progressText(t)} documents done`" />
          <div v-if="t.certificate" class="flex flex-col gap-1">
            <p class="text-[12px] text-ink-4">Certificate</p>
            <TrainingCertificateRow :certificate="t.certificate" :title="t.title" />
          </div>
          <ol class="flex flex-col gap-3">
            <li v-for="s in t.steps" :key="s.documentId" class="text-[12.5px]/5">
              <p class="truncate text-ink-1"><span class="font-mono text-[11.5px] text-ink-4">{{ s.number }}</span> {{ s.title }}</p>
              <p class="text-ink-3">{{ s.readAt ? `Read ${shortDate(s.readAt)}` : 'Not read yet' }}</p>
              <template v-if="s.quiz">
                <p class="text-ink-3">
                  Quiz:
                  <template v-if="!s.quiz.attempts.length">not taken</template>
                  <template v-else>best {{ best(s) }}% · {{ s.quiz.attempts.length }} {{ s.quiz.attempts.length === 1 ? 'attempt' : 'attempts' }}<template v-if="passed(s)"> · passed</template></template>
                  <template v-if="left(s) !== null && !passed(s)"> · {{ left(s) === 0 ? 'no attempts left' : `${left(s)} left` }}</template>
                </p>
                <ul v-if="s.quiz.attempts.length" class="mt-1 flex flex-col gap-0.5 border-l-[0.5px] border-line pl-2.5 text-[12px] text-ink-4">
                  <li v-for="(a, i) in s.quiz.attempts" :key="a.id">
                    Attempt {{ i + 1 }}: <span class="font-mono text-ink-2">{{ a.score }}%</span> {{ a.passed ? 'passed' : 'not passed' }} · {{ shortDate(a.submittedAt) }} · {{ took(a) }}
                  </li>
                </ul>
                <UiButton v-if="t.manage && left(s) === 0 && !passed(s)" size="sm" class="mt-2" @click="startGiving(t, s)">Give more attempts</UiButton>
              </template>
            </li>
          </ol>
        </div>
      </UiTray>
    </template>
  </UiSidePanel>
  <TrainingRemindDialog
    v-if="record" v-model:open="remindingOpen" :training="reminding ?? { id: '', title: '' }"
    :people="[{ userId: record.userId, name: record.name }]" @sent="load"
  />
  <UiConfirmDialog
    v-model:open="givingOpen" :title="`Give ${record?.name ?? 'them'} more attempts?`"
    :description="giving ? `They’ve used every attempt at the ${giving.step.number} quiz in ${giving.training.title}. Giving more unlocks it for them alone, and the audit log records it.` : ''"
    confirm-label="Give attempts" :busy="busy" busy-label="Giving…" :error="giveError" @confirm="give"
  >
    <template #fields>
      <UiPicker v-model="count" single variant="field" label="Attempts to give" :options="[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: n === 1 ? '1 attempt' : `${n} attempts` }))" />
    </template>
  </UiConfirmDialog>
</template>
