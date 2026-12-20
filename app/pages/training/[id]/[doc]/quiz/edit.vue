<script setup lang="ts">
import { PhGraduationCap } from '@phosphor-icons/vue'
import { ChevronDown, Ellipsis, EyeOff, Plus, Send, Trash2 } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { DEFAULT_PASS_MARK, MAX_ATTEMPTS, MAX_QUESTIONS, QUESTION_KINDS, blankQuestion, isReady, problemOf, type QuestionKind, type Quiz, type QuizQuestion } from '#shared/quiz'
import type { TrainingPage } from '#shared/training'
import type { SaveState } from '~/composables/useDocumentEditing'
import type { QuizDraftAsk } from '~/composables/useQuiz'

definePageMeta({
  crumbs: ({ params, training }) => [
    { label: 'Training', to: '/training?tab=all' },
    { label: training(String(params.id)) ?? 'Training', to: `/training/${String(params.id)}/manage` },
    { label: `${String(params.doc)} quiz` },
  ],
})

/** Building one document's quiz: questions as cards, saved as they're edited, settings beside them */
const route = useRoute()
const sopee = useSopee()
const training = useTraining()
const { notify } = useToast()
const trainingId = computed(() => String(route.params.id))
const number = computed(() => String(route.params.doc))
const page = ref<TrainingPage | null>(null)
const missing = ref(false)
const loadError = ref('')
const step = computed(() => page.value?.steps.find((s) => s.document.number === number.value) ?? null)
const manage = computed(() => !!page.value && sopee.canEdit.value && canManageDocument({ owner: page.value.owner }, sopee.me.value) && page.value.status !== 'archived')
const quizApi = useQuiz(trainingId, () => step.value?.document.id ?? '')

const quiz = ref<Quiz | null>(null)
const questions = ref<QuizQuestion[]>([])
const settings = reactive({ passMark: DEFAULT_PASS_MARK, drawCount: null as number | null, shuffle: false, showAnswers: true, maxAttempts: null as number | null })
const sections = ref<{ id: string; label: string }[]>([])

async function load() {
  loadError.value = ''
  const r = await training.loadPage(trainingId.value)
  if (r.error) return void (loadError.value = r.error)
  page.value = r.page
  missing.value = !r.page || !step.value
  if (missing.value || !manage.value) return
  const [q, s] = await Promise.all([
    quizApi.load(),
    (await backend()).from('document_section').select('id, number, heading').eq('document_id', step.value!.document.id).order('ordinal'),
  ])
  if (q.error) return void (loadError.value = q.error)
  sections.value = (s.data ?? []).filter((x) => x.heading).map((x) => ({ id: x.id, label: `${x.number ? `§${x.number} ` : ''}${x.heading}` }))
  apply(q.quiz)
  ready = true
}
function apply(q: Quiz | null) {
  quiz.value = q
  questions.value = q ? q.questions.map((x) => ({ ...x, options: x.options.map((o) => ({ ...o })) })) : []
  if (q) Object.assign(settings, { passMark: q.passMark, drawCount: q.drawCount, shuffle: q.shuffle, showAnswers: q.showAnswers, maxAttempts: q.maxAttempts })
  stored = snapshot()
}
watch(() => [sopee.orgId.value, trainingId.value, number.value], load, { immediate: true })

// ── saved as it's edited ──────────────────────────────────────────────────────────────────
const saveState = ref<SaveState>('saved')
const saveError = ref('')
let ready = false
let stored = ''
let timer: ReturnType<typeof setTimeout> | null = null
let inflight: Promise<void> | null = null
const snapshot = () => JSON.stringify([questions.value, settings])
watch([questions, settings], () => {
  if (!ready || snapshot() === stored) return
  saveState.value = 'dirty'
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void save(), 800)
}, { deep: true })
async function save(): Promise<boolean> {
  if (timer) clearTimeout(timer)
  timer = null
  if (inflight) await inflight
  if (saveState.value !== 'dirty' && saveState.value !== 'error') return saveState.value === 'saved'
  saveState.value = 'saving'
  const sent = snapshot()
  inflight = (async () => {
    const r = await quizApi.save({ ...settings, questions: questions.value })
    if (r.error) {
      saveState.value = 'error'
      saveError.value = r.error
      return
    }
    quiz.value = { ...r.data!.quiz, questions: quiz.value?.questions ?? [] }
    stored = sent
    saveState.value = snapshot() === sent ? 'saved' : 'dirty'
    saveError.value = ''
  })()
  await inflight
  inflight = null
  return isSaved()
}
// Read again after awaiting: the save changed it
const isSaved = () => saveState.value === 'saved'
onBeforeRouteLeave(() => void save())

// ── questions ─────────────────────────────────────────────────────────────────────────────
const newId = () => crypto.randomUUID()
const readyCount = computed(() => questions.value.filter(isReady).length)
const draftedCount = computed(() => questions.value.filter((q) => q.drafted).length)
const unfinished = computed(() => questions.value.map((q, i) => ({ i, problem: problemOf(q) })).filter((x) => x.problem))
const publishable = computed(() => questions.value.length > 0 && !unfinished.value.length)
const focusLast = () => document.getElementById(`prompt-${questions.value.at(-1)!.id}`)?.focus()
let added = false
async function add(kind: QuestionKind) {
  questions.value.push(blankQuestion(kind, newId))
  added = true
  await nextTick()
  focusLast()
}
// The menu would hand focus back to its button; the new question keeps it
function menuClosed(e: Event) {
  if (!added) return
  added = false
  e.preventDefault()
  focusLast()
}
function move(from: number, to: number) {
  const next = [...questions.value]
  next.splice(to, 0, next.splice(from, 1)[0]!)
  questions.value = next
}
const { item: dragItem, handle: dragHandle, dragging, over } = useDragSort(`quiz-${trainingId.value}`, move)
function duplicate(i: number) {
  const q = questions.value[i]!
  questions.value.splice(i + 1, 0, { ...q, id: newId(), drafted: false, options: q.options.map((o) => ({ ...o, id: q.kind === 'true_false' ? o.id : newId() })) })
}
function remove(i: number) {
  questions.value.splice(i, 1)
  notify(`Question ${i + 1} deleted`)
}

// ── drafted by Sopee Agent ───────────────────────────────────────────────────────────────
const drafting = ref(false)
const draftOpen = ref(false)
async function draft(ask: QuizDraftAsk) {
  drafting.value = true
  if (!(await save())) {
    drafting.value = false
    return notify(saveError.value || 'Couldn’t save the quiz')
  }
  const r = await quizApi.draft(ask)
  drafting.value = false
  if (r.error) return notify(r.error)
  ready = false
  apply(r.data!.quiz)
  await nextTick()
  ready = true
  draftOpen.value = false
  notify(`${r.data!.added} ${r.data!.added === 1 ? 'question' : 'questions'} drafted. Check each one, then keep it, change it or delete it`)
}

// ── publishing ────────────────────────────────────────────────────────────────────────────
const busy = ref(false)
const deleting = ref(false)
async function run(fn: () => Promise<{ error: string | null }>, done: string) {
  busy.value = true
  const ok = await save()
  const r = ok ? await fn() : { error: saveError.value || 'Couldn’t save the quiz' }
  busy.value = false
  notify(r.error ?? done)
  if (!r.error) {
    const q = await quizApi.load()
    if (q.quiz) quiz.value = { ...q.quiz, questions: quiz.value?.questions ?? [] }
  }
  return !r.error
}
const publish = () => run(quizApi.publish, `Published. People take it after reading ${number.value}`)
const unpublish = () => run(quizApi.unpublish, 'Unpublished. Nobody is asked to take it')
async function removeQuiz() {
  busy.value = true
  const r = await quizApi.remove()
  busy.value = false
  if (r.error) return notify(r.error)
  ready = false
  deleting.value = false
  notify('Quiz deleted')
  await navigateTo(`/training/${trainingId.value}/manage`)
}
const drawOptions = computed(() => [
  { value: 'all', label: 'All questions', hint: `${readyCount.value} now` },
  ...Array.from({ length: Math.max(0, readyCount.value - 1) }, (_, i) => i + 1)
    .map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'question' : 'questions'}`, hint: 'Drawn at random each time' })),
])
const attemptOptions = [
  { value: 'any', label: 'Unlimited', hint: 'They can try until they pass' },
  ...Array.from({ length: MAX_ATTEMPTS }, (_, i) => i + 1).map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'attempt' : 'attempts'}`, hint: 'Then whoever manages the training can give more' })),
]
const passDraft = ref<string | number>(DEFAULT_PASS_MARK)
watch(() => settings.passMark, (v) => (passDraft.value = v), { immediate: true })
function savePass() {
  const n = Math.round(Number(passDraft.value))
  if (Number.isFinite(n) && n >= 1 && n <= 100) settings.passMark = n
  else passDraft.value = settings.passMark
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader>
      <template v-if="manage && step" #actions>
        <UiSaveState v-if="quiz || questions.length" :state="saveState" :error="saveError" />
        <UiButton v-if="quiz?.status !== 'published'" variant="primary" :disabled="busy || !publishable" :title="publishable ? undefined : questions.length ? 'Finish every question first' : 'Add a question first'" @click="publish"><Send aria-hidden="true" /> Publish</UiButton>
        <DropdownMenuRoot v-if="quiz">
          <DropdownMenuTrigger as-child>
            <UiButton icon aria-label="More actions"><Ellipsis aria-hidden="true" /></UiButton>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-56 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem v-if="quiz.status === 'published'" class="sp-menu-item" @select="unpublish"><EyeOff aria-hidden="true" /> Unpublish</DropdownMenuItem>
              <DropdownMenuItem class="sp-menu-item text-bad" @select="deleting = true"><Trash2 aria-hidden="true" /> Delete quiz</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </template>
    </UiPageHeader>

    <p v-if="loadError" role="alert" class="mx-5 my-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
      {{ loadError }} <UiButton size="sm" @click="load">Try again</UiButton>
    </p>
    <UiEmpty v-else-if="missing" title="That quiz no longer exists" body="The document may have been taken out of the training, or the training deleted.">
      <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
      <UiButton to="/training">Go to Training</UiButton>
    </UiEmpty>
    <UiSkeleton v-else-if="!page" shape="table" :columns="2" label="Loading the quiz…" />
    <UiEmpty v-else-if="!manage" title="Only its owner, or a workspace owner or admin, can change this quiz" :body="page.status === 'archived' ? 'The training is archived. Restore it to change its quizzes.' : undefined">
      <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
      <UiButton :to="`/training/${page.id}`">Back to the training</UiButton>
    </UiEmpty>

    <div v-else-if="step" class="mx-auto grid w-full max-w-[1120px] gap-6 px-5 py-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div class="flex min-w-0 flex-col gap-4">
        <header class="flex min-w-0 flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <UiStatusPill :status="quiz?.status ?? 'draft'" />
            <span class="text-[13px] text-ink-4">{{ questions.length }} {{ questions.length === 1 ? 'question' : 'questions' }}<template v-if="draftedCount"> · {{ draftedCount }} to check</template></span>
          </div>
          <h1 class="text-[22px]/8 font-medium tracking-[-0.015em] text-ink-1">Quiz on {{ step.document.number }} {{ step.document.title }}</h1>
          <p class="max-w-prose text-[13.5px]/6 text-ink-3">People in {{ page.title }} take it after reading the document. It’s done once they pass.</p>
        </header>

        <UiEmpty v-if="!questions.length" title="No questions yet" body="Write your own, or have Sopee Agent draft them from the document for you to check.">
          <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
          <UiButton variant="primary" @click="draftOpen = true">Draft with Sopee Agent</UiButton>
          <UiButton @click="add('single')"><Plus aria-hidden="true" /> Add a question</UiButton>
        </UiEmpty>

        <ol v-else class="flex flex-col gap-3" aria-label="Questions">
          <li
            v-for="(q, i) in questions" :key="q.id" v-bind="dragItem(i)"
            :class="[over === i && dragging !== i && 'rounded-xl ring-[1.5px] ring-accent', dragging === i && 'opacity-40']"
          >
            <TrainingQuizQuestion
              v-model="questions[i]!" :index="i" :count="questions.length" :sections="sections" :handle="dragHandle(i, questions.length)"
              @move="(by) => move(i, i + by)" @duplicate="duplicate(i)" @remove="remove(i)"
            />
          </li>
        </ol>

        <div v-if="questions.length" class="flex flex-wrap items-center gap-2">
          <DropdownMenuRoot v-if="questions.length < MAX_QUESTIONS">
            <DropdownMenuTrigger class="sp-btn"><Plus aria-hidden="true" /> Add question <ChevronDown aria-hidden="true" /></DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent align="start" :side-offset="4" class="z-50 w-56 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card" @close-auto-focus="menuClosed">
                <DropdownMenuItem v-for="(k, key) in QUESTION_KINDS" :key="key" class="sp-menu-item" @select="add(key)">{{ k.label }}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
          <UiButton v-if="questions.length < MAX_QUESTIONS" @click="draftOpen = true">Draft more with Sopee Agent</UiButton>
        </div>
      </div>

      <aside class="flex min-w-0 flex-col gap-4">
        <UiCard>
          <UiCardHeader title="Settings" />
          <dl class="flex flex-col gap-3 px-4 py-3.5 text-[13px]">
            <div class="flex flex-col gap-1">
              <dt><label for="qz-pass" class="text-[12px] text-ink-4">Pass mark</label></dt>
              <dd class="flex items-center gap-2">
                <input id="qz-pass" v-model="passDraft" type="number" inputmode="numeric" min="1" max="100" class="sp-field h-8 w-20 text-[13px]" @keydown.enter.prevent="savePass" @blur="savePass">
                <span class="text-ink-3">% of answers right</span>
              </dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-[12px] text-ink-4">Questions each time</dt>
              <dd>
                <UiPicker
                  :model-value="[settings.drawCount ? String(settings.drawCount) : 'all']" :options="drawOptions" single variant="field" label="Questions each time"
                  @update:model-value="(v) => v[0] && (settings.drawCount = v[0] === 'all' ? null : Number(v[0]))"
                />
              </dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt class="text-[12px] text-ink-4">Attempts allowed</dt>
              <dd>
                <UiPicker
                  :model-value="[settings.maxAttempts ? String(settings.maxAttempts) : 'any']" :options="attemptOptions" single variant="field" label="Attempts allowed"
                  @update:model-value="(v) => v[0] && (settings.maxAttempts = v[0] === 'any' ? null : Number(v[0]))"
                />
              </dd>
            </div>
            <div class="flex items-start justify-between gap-3">
              <div class="flex flex-col gap-0.5">
                <dt id="qz-shuffle" class="text-ink-1">Shuffle</dt>
                <dd class="text-[12px]/4 text-ink-4">Questions and answers come in a different order each time.</dd>
              </div>
              <UiSwitch v-model="settings.shuffle" aria-labelledby="qz-shuffle" class="mt-0.5" />
            </div>
            <div class="flex items-start justify-between gap-3">
              <div class="flex flex-col gap-0.5">
                <dt id="qz-answers" class="text-ink-1">Show the answers</dt>
                <dd class="text-[12px]/4 text-ink-4">Once they’ve sent their answers: which they got right, the right answers and the explanations.</dd>
              </div>
              <UiSwitch v-model="settings.showAnswers" aria-labelledby="qz-answers" class="mt-0.5" />
            </div>
          </dl>
        </UiCard>
        <UiCard v-if="unfinished.length">
          <UiCardHeader title="Before publishing" />
          <ul class="flex flex-col gap-1.5 px-4 py-3 text-[12.5px]/5">
            <li v-for="u in unfinished.slice(0, 6)" :key="u.i">
              <a :href="`#prompt-${questions[u.i]!.id}`" class="text-ink-2 underline-offset-2 hover:underline">Question {{ u.i + 1 }}</a>: <span class="text-ink-3">{{ u.problem }}</span>
            </li>
            <li v-if="unfinished.length > 6" class="text-ink-4">and {{ unfinished.length - 6 }} more</li>
          </ul>
        </UiCard>
      </aside>
    </div>

    <TrainingQuizDraftDialog v-if="step" v-model:open="draftOpen" :document="`${step.document.number} ${step.document.title}`" :room="MAX_QUESTIONS - questions.length" :busy="drafting" @draft="draft" />
    <UiConfirmDialog
      v-if="step" v-model:open="deleting" :title="`Delete the quiz on ${step.document.number}?`" description="Its questions are deleted. A quiz people have taken is kept with their scores; unpublish it instead."
      confirm-label="Delete quiz" danger :busy="busy" busy-label="Deleting…" @confirm="removeQuiz"
    />
  </div>
</template>
