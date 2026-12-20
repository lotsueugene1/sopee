<script setup lang="ts">
import { PhGraduationCap } from '@phosphor-icons/vue'
import { ArrowDown, ArrowUp, CircleCheck, CircleX, GripVertical } from 'lucide-vue-next'
import type { MyQuiz, QuizAnswer, QuizResult, TraineeQuestion } from '#shared/quiz'
import { stepOpen, type TrainingPage } from '#shared/training'

definePageMeta({
  crumbs: ({ params, training }) => [
    { label: 'Training', to: '/training' },
    { label: training(String(params.id)) ?? 'Training', to: `/training/${String(params.id)}` },
    { label: `${String(params.doc)}`, to: `/training/${String(params.id)}/${String(params.doc)}` },
    { label: 'Quiz' },
  ],
})

/** Taking a document's quiz: one question at a time, marked by the server, then the results */
const route = useRoute()
const sopee = useSopee()
const training = useTraining()
const { shortDate } = useFormat()
const { notify } = useToast()
const trainingId = computed(() => String(route.params.id))
const number = computed(() => String(route.params.doc))
const page = ref<TrainingPage | null>(null)
const loadError = ref('')
const step = computed(() => page.value?.steps.find((s) => s.document.number === number.value) ?? null)
const assigned = computed(() => !!page.value?.mine && page.value.status === 'published')
const quizOn = computed(() => assigned.value && step.value?.quiz?.status === 'published' && step.value.document.status === 'published')
const quizApi = useQuiz(trainingId, () => step.value?.document.id ?? '')
const mine = ref<MyQuiz | null>(null)
const usedUp = computed(() => mine.value?.left === 0)
const whoGives = computed(() => (page.value?.owner ? `${page.value.owner.name}, who manages ${page.value.title}, or a workspace owner or admin` : 'A workspace owner or admin'))

async function load() {
  loadError.value = ''
  const r = await training.loadPage(trainingId.value)
  if (r.error) return void (loadError.value = r.error)
  page.value = r.page
  if (!quizOn.value || !step.value?.readAt) return
  const m = await quizApi.mine()
  if (m.error) return void (loadError.value = m.error)
  mine.value = m.data!
  if (m.data!.open) begin(m.data!.open)
}
watch(() => [sopee.orgId.value, trainingId.value, number.value], load, { immediate: true })

// ── answering ─────────────────────────────────────────────────────────────────────────────
const attempt = ref<{ attemptId: string; questions: TraineeQuestion[] } | null>(null)
const answers = ref<Record<string, QuizAnswer>>({})
const at = ref(0)
const missingAnswer = ref(false)
const result = ref<QuizResult | null>(null)
const busy = ref(false)
const heading = useTemplateRef<HTMLElement>('heading')
const keyOf = (id: string) => `sopee:quiz:${id}`

function begin(a: { attemptId: string; questions: TraineeQuestion[] }) {
  attempt.value = a
  result.value = null
  at.value = 0
  missingAnswer.value = false
  let kept: Record<string, QuizAnswer> = {}
  try {
    kept = JSON.parse(sessionStorage.getItem(keyOf(a.attemptId)) ?? '{}')
  } catch { /* a damaged copy starts afresh */ }
  answers.value = Object.fromEntries(a.questions.map((q) => [q.id, kept[q.id] ?? (q.kind === 'order' ? q.options.map((o) => o.id) : q.kind === 'multiple' ? [] : '')]))
}
watch(answers, (v) => attempt.value && sessionStorage.setItem(keyOf(attempt.value.attemptId), JSON.stringify(v)), { deep: true })

const current = computed(() => attempt.value?.questions[at.value] ?? null)
const answered = (q: TraineeQuestion) => {
  const a = answers.value[q.id]
  return q.kind === 'order' || (Array.isArray(a) ? a.length > 0 : !!a)
}
const last = computed(() => !!attempt.value && at.value === attempt.value.questions.length - 1)

async function start() {
  busy.value = true
  const r = await quizApi.start()
  busy.value = false
  if (r.error) return notify(r.error)
  begin(r.data!)
  await nextTick()
  heading.value?.focus()
}
async function next() {
  if (!current.value) return
  if (!answered(current.value)) {
    missingAnswer.value = true
    return
  }
  missingAnswer.value = false
  if (!last.value) {
    at.value++
    await nextTick()
    return heading.value?.focus()
  }
  busy.value = true
  const r = await quizApi.submit(attempt.value!.attemptId, answers.value)
  busy.value = false
  if (r.error) return notify(r.error)
  sessionStorage.removeItem(keyOf(attempt.value!.attemptId))
  result.value = r.data!
  attempt.value = null
  const p = await training.loadPage(trainingId.value)
  if (p.page) page.value = p.page
  const m = await quizApi.mine()
  if (m.data) mine.value = m.data
  void training.loadMine(true)
  await nextTick()
  heading.value?.focus()
}
async function back() {
  missingAnswer.value = false
  at.value = Math.max(0, at.value - 1)
  await nextTick()
  heading.value?.focus()
}
function moveStep(i: number, by: -1 | 1) {
  const q = current.value!
  const order = [...(answers.value[q.id] as string[])]
  order.splice(i + by, 0, order.splice(i, 1)[0]!)
  answers.value[q.id] = order
}
const { item: dragItem, handle: dragHandle, dragging, over } = useDragSort('quiz-order', (from, to) => {
  const q = current.value!
  const order = [...(answers.value[q.id] as string[])]
  order.splice(to, 0, order.splice(from, 1)[0]!)
  answers.value[q.id] = order
})
const textOf = (q: TraineeQuestion, id: string) => q.options.find((o) => o.id === id)?.text ?? ''
const HINT = { single: 'Select one answer.', multiple: 'Select all that apply.', true_false: 'Select one answer.', order: 'Put these in the right order: drag them, or use the arrows.' } as const

// ── after it ──────────────────────────────────────────────────────────────────────────────
const nextStep = computed(() => {
  const t = page.value
  if (!t || !step.value) return null
  return t.steps.find((s, n) => s.document.id !== step.value!.document.id && s.document.status === 'published' && !s.doneAt && stepOpen(t.steps, n, t.inOrder)) ?? null
})
const answerText = (r: NonNullable<QuizResult['questions']>[number], a: QuizAnswer | null | undefined) => {
  if (a == null || (Array.isArray(a) && !a.length) || a === '') return 'No answer'
  const ids = Array.isArray(a) ? a : [a]
  return r.kind === 'order' ? ids.map((id, i) => `${i + 1}. ${r.options.find((o) => o.id === id)?.text ?? ''}`).join('  ') : ids.map((id) => r.options.find((o) => o.id === id)?.text ?? '').join(', ')
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader />
    <p v-if="loadError" role="alert" class="mx-5 my-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
      {{ loadError }} <UiButton size="sm" @click="load">Try again</UiButton>
    </p>
    <UiSkeleton v-else-if="!page" shape="table" :columns="1" label="Loading the quiz…" />
    <UiEmpty v-else-if="page && (!step || !quizOn)" title="There’s no quiz to take here" body="It may have been unpublished, or this training isn’t assigned to you.">
      <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
      <UiButton :to="`/training/${trainingId}`">Back to the training</UiButton>
    </UiEmpty>

    <div v-else-if="page && step" class="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-5 py-8">
      <!-- the results -->
      <template v-if="result">
        <header class="flex flex-col items-start gap-2">
          <UiStatusPill :status="result.passed ? 'passed' : 'failed'" />
          <h1 ref="heading" tabindex="-1" class="text-[22px]/8 font-medium tracking-[-0.015em] text-ink-1 outline-none">You scored {{ result.score }}%</h1>
          <p class="text-[13.5px]/6 text-ink-3">
            {{ result.passed ? `You passed the quiz on ${step.document.number}.` : `You needed ${result.passMark}% to pass.` }}
            <template v-if="result.passed && step.doneAt"> {{ step.document.number }} is done in {{ page.title }}.</template>
          </p>
          <div class="mt-1 flex flex-wrap gap-2">
            <template v-if="result.passed">
              <UiButton v-if="nextStep" variant="primary" :to="`/training/${page.id}/${nextStep.document.number}`">Next: {{ nextStep.document.number }}</UiButton>
              <UiButton :variant="nextStep ? 'default' : 'primary'" :to="`/training/${page.id}`">Back to the training</UiButton>
            </template>
            <template v-else>
              <UiButton v-if="!usedUp" variant="primary" :disabled="busy" @click="start">{{ busy ? 'Starting…' : 'Try again' }}</UiButton>
              <UiButton :to="`/training/${page.id}/${step.document.number}`">Read {{ step.document.number }} again</UiButton>
            </template>
          </div>
          <p v-if="!result.passed && usedUp" class="rounded-lg bg-surface-well p-3 text-[13px]/5 text-ink-2 ring-[0.5px] ring-line-soft" data-testid="quiz-used-up">
            That was your last attempt. {{ whoGives }} can give you more.
          </p>
          <p v-else-if="!result.passed && mine?.left" class="text-[13px] text-ink-3">{{ mine.left }} {{ mine.left === 1 ? 'attempt' : 'attempts' }} left.</p>
        </header>
        <section v-if="result.questions" aria-labelledby="quiz-review" class="flex flex-col gap-2">
          <UiSectionLabel><span id="quiz-review">Your answers</span></UiSectionLabel>
          <UiCard as="ol">
            <li v-for="(r, i) in result.questions" :key="r.id" class="flex gap-3 border-b-[0.5px] border-line-soft px-4 py-3.5 last:border-b-0">
              <component :is="r.right ? CircleCheck : CircleX" class="mt-0.5 size-4 shrink-0" :class="r.right ? 'text-ok' : 'text-bad'" aria-hidden="true" />
              <div class="flex min-w-0 flex-col gap-1 text-[13px]/5">
                <p class="font-medium text-ink-1"><span class="sr-only">{{ r.right ? 'Right. ' : 'Wrong. ' }}</span>{{ i + 1 }}. {{ r.prompt }}</p>
                <p class="text-ink-3">Your answer: <span class="text-ink-2">{{ answerText(r, r.answer) }}</span></p>
                <p v-if="!r.right" class="text-ink-3">Right answer: <span class="text-ink-2">{{ answerText(r, r.correct) }}</span></p>
                <p v-if="r.explanation" class="text-ink-3">{{ r.explanation }}</p>
              </div>
            </li>
          </UiCard>
        </section>
      </template>

      <!-- one question at a time -->
      <form v-else-if="attempt && current" class="flex flex-col gap-5" novalidate @submit.prevent="next">
        <UiStepBar :done="attempt.questions.map((q, i) => i < at)" :label="`Quiz on ${step.document.number}`" :text="`Question ${at + 1} of ${attempt.questions.length}`" />
        <!-- Keyed by question: answers in two questions can share ids, and a radio's card mustn't turn into a checkbox -->
        <fieldset :key="current.id" class="flex flex-col gap-3" :aria-describedby="missingAnswer ? 'quiz-missing' : 'quiz-hint'">
          <legend class="contents">
            <h1 ref="heading" tabindex="-1" class="mb-1 text-[19px]/7 font-medium tracking-[-0.01em] text-pretty text-ink-1 outline-none">{{ current.prompt }}</h1>
          </legend>
          <p id="quiz-hint" class="text-[13px] text-ink-4">{{ HINT[current.kind] }}</p>
          <p v-if="missingAnswer" id="quiz-missing" role="alert" class="text-[13px] font-medium text-bad">{{ current.kind === 'multiple' ? 'Select at least one answer' : 'Select an answer' }}</p>
          <ol v-if="current.kind === 'order'" class="flex flex-col gap-2">
            <li
              v-for="(id, i) in (answers[current.id] as string[])" :key="id" v-bind="dragItem(i)"
              class="flex items-center gap-2 rounded-lg p-2 ring-[0.5px] ring-line-field"
              :class="[over === i && dragging !== i && 'ring-[1.5px] ring-accent', dragging === i && 'opacity-40']"
            >
              <button
                type="button" v-bind="dragHandle(i, current.options.length)"
                class="grid h-8 w-6 shrink-0 cursor-grab place-items-center rounded-md text-ink-5 hover:bg-surface-hover hover:text-ink-2 active:cursor-grabbing"
                :aria-label="`Reorder ${textOf(current, id)}: drag, or press the up and down arrow keys`"
              ><GripVertical class="size-4" aria-hidden="true" /></button>
              <span class="grid size-6 shrink-0 place-items-center rounded-md bg-surface-chip text-[12px] font-semibold text-ink-2" aria-hidden="true">{{ i + 1 }}</span>
              <span class="min-w-0 flex-1 text-[13px] font-medium text-ink-1">{{ textOf(current, id) }}</span>
              <UiButton size="sm" variant="ghost" icon :disabled="i === 0" :aria-label="`Move ${textOf(current, id)} up`" @click="moveStep(i, -1)"><ArrowUp aria-hidden="true" /></UiButton>
              <UiButton size="sm" variant="ghost" icon :disabled="i === current.options.length - 1" :aria-label="`Move ${textOf(current, id)} down`" @click="moveStep(i, 1)"><ArrowDown aria-hidden="true" /></UiButton>
            </li>
          </ol>
          <div v-else class="flex flex-col gap-2">
            <UiChoiceCard
              v-for="o in current.options" :key="o.id" v-model="answers[current.id]!" :type="current.kind === 'multiple' ? 'checkbox' : 'radio'"
              :value="o.id" :name="`q-${current.id}`" :title="o.text"
            />
          </div>
        </fieldset>
        <div class="flex flex-wrap items-center gap-2">
          <UiButton type="submit" variant="primary" :disabled="busy">{{ last ? (busy ? 'Sending…' : 'Send answers') : 'Next' }}</UiButton>
          <UiButton v-if="at > 0" variant="ghost" :disabled="busy" @click="back">Back</UiButton>
        </div>
      </form>

      <!-- before starting -->
      <template v-else>
        <header class="flex flex-col items-start gap-2">
          <UiStatusPill v-if="step.myQuiz?.passedAt" status="passed" />
          <h1 ref="heading" tabindex="-1" class="text-[22px]/8 font-medium tracking-[-0.015em] text-ink-1 outline-none">Quiz on {{ step.document.number }} {{ step.document.title }}</h1>
          <p class="text-[13.5px]/6 text-ink-3">
            {{ step.quiz!.drawCount ?? step.quiz!.ready }} {{ (step.quiz!.drawCount ?? step.quiz!.ready) === 1 ? 'question' : 'questions' }}, one at a time. You pass with {{ step.quiz!.passMark }}% right<template v-if="!step.myQuiz?.passedAt">, and then {{ step.document.number }} is done in {{ page.title }}</template>.
            <template v-if="mine?.left != null && !usedUp"> You have {{ mine.left }} {{ mine.left === 1 ? 'attempt' : 'attempts' }} left.</template>
          </p>
        </header>
        <template v-if="!step.readAt">
          <p class="rounded-lg bg-accent-soft p-3 text-[13px]/5 text-ink-2 ring-[0.5px] ring-accent-line">Read {{ step.document.number }} to the end and confirm you’ve read it, then take the quiz.</p>
          <div><UiButton variant="primary" :to="`/training/${page.id}/${step.document.number}`">Read {{ step.document.number }}</UiButton></div>
        </template>
        <template v-else>
          <p v-if="usedUp" class="rounded-lg bg-surface-well p-3 text-[13px]/5 text-ink-2 ring-[0.5px] ring-line-soft" data-testid="quiz-used-up">
            You’ve used every attempt at this quiz. {{ whoGives }} can give you more.
          </p>
          <div class="flex flex-wrap gap-2">
            <UiButton v-if="!usedUp" variant="primary" :disabled="busy" @click="start">{{ busy ? 'Starting…' : mine?.attempts.length ? 'Take it again' : 'Start the quiz' }}</UiButton>
            <UiButton :to="`/training/${page.id}/${step.document.number}`">Read {{ step.document.number }} again</UiButton>
          </div>
          <section v-if="mine?.attempts.length" aria-labelledby="quiz-attempts" class="flex flex-col gap-2">
            <UiSectionLabel><span id="quiz-attempts">Your attempts</span></UiSectionLabel>
            <UiCard as="ol">
              <UiRow
                v-for="a in mine.attempts" :key="a.id" as="li" :icon="a.passed ? CircleCheck : CircleX" :icon-class="a.passed ? 'text-ok' : 'text-bad'"
                :label="`${a.score}%`" :hint="`${a.passed ? 'Passed' : 'Not passed'} · ${shortDate(a.submittedAt)}`"
              />
            </UiCard>
          </section>
        </template>
      </template>
    </div>
  </div>
</template>
