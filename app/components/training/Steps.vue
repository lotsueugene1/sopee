<script setup lang="ts">
import { CircleCheck, CircleDashed, CircleDot, CircleSlash, GripVertical, Lock, Trash2 } from 'lucide-vue-next'
import type { PickerOption } from '~/components/ui/Picker.vue'
import { DOC_TYPES } from '#shared/library'
import { MAX_STEPS, stepOpen, type TrainingPage, type TrainingStep } from '#shared/training'

/**
 * A training's documents, in order. For whoever is assigned it, each says whether they've read it and opens it;
 * for whoever may change it, a handle reorders it, a button takes it out and another builds its quiz.
 */
const { page, manage, preview = false } = defineProps<{ page: TrainingPage; manage: boolean; preview?: boolean }>()
const emit = defineEmits<{ change: [documentIds: string[]] }>()
const sopee = useSopee()
const { shortDate } = useFormat()

// Changes show at once and are saved after, so a second move works on the order the first one left
const order = ref<string[]>([])
watch(() => page.steps.map((s) => s.document.id).join(), () => (order.value = page.steps.map((s) => s.document.id)), { immediate: true })
const steps = computed(() => order.value.map((id) => page.steps.find((s) => s.document.id === id)).filter((s): s is TrainingStep => !!s))
// A preview shows it as someone who has just been given it; managing it shows no reading
const assigned = computed(() => !manage && ((!!page.mine && page.status === 'published') || preview))
const ids = () => [...order.value]
function change(next: string[]) {
  order.value = next
  emit('change', next)
}
const { item: dragItem, handle: dragHandle, dragging, over } = useDragSort(`training-${page.id}`, (from, to) => {
  const next = ids()
  next.splice(to, 0, next.splice(from, 1)[0]!)
  change(next)
})
const removeAt = (i: number) => change(ids().filter((_, n) => n !== i))

/** Once read, it opens to look at again, even while waiting on its quiz */
const reads = (s: TrainingStep) => assigned.value && !s.doneAt && !s.readAt
/** The first one still to read, which gets the primary button */
const nextIndex = computed(() => steps.value.findIndex((s, i) => s.document.status === 'published' && !s.doneAt && stepOpen(steps.value, i, page.inOrder)))

function state(s: TrainingStep, i: number) {
  if (s.document.status !== 'published') return { icon: CircleSlash, tone: 'text-ink-5', hint: 'No longer published, so it doesn’t count', open: false }
  const quizOn = s.quiz?.status === 'published'
  if (!assigned.value) return { icon: CircleDashed, tone: 'text-ink-4', hint: [`${DOC_TYPES[s.document.docType]?.label ?? 'Document'} · version ${s.document.version}`, quizHint(s)].filter(Boolean).join(' · '), open: true }
  if (s.doneAt) {
    return { icon: CircleCheck, tone: 'text-ok', hint: [`Read ${shortDate(s.readAt ?? s.doneAt)}`, quizOn && s.myQuiz?.best != null && `quiz passed, ${s.myQuiz.best}%`].filter(Boolean).join(' · '), sr: 'Done. ', open: true }
  }
  if (!stepOpen(steps.value, i, page.inOrder)) return { icon: Lock, tone: 'text-ink-5', hint: 'Cannot start yet', sr: '', open: false }
  if (s.readAt && quizOn) return { icon: CircleDot, tone: 'text-info', hint: s.myQuiz?.attempts ? `Read · quiz not passed yet, best ${s.myQuiz.best}%` : 'Read · quiz to pass', sr: '', open: true, quiz: true }
  return { icon: CircleDashed, tone: 'text-ink-4', hint: quizOn ? 'Not read yet · then a quiz' : 'Not read yet', sr: '', open: true }
}
/** For whoever builds the training: whether the document has a quiz yet */
function quizHint(s: TrainingStep) {
  if (!manage || !s.quiz) return ''
  return `Quiz, ${s.quiz.questions} ${s.quiz.questions === 1 ? 'question' : 'questions'}${s.quiz.status === 'draft' ? ', draft' : ''}`
}

// ── adding documents ──────────────────────────────────────────────────────────────────────
const query = ref('')
const found = ref<PickerOption[]>([])
const adding = ref<string[]>([])
const pickerOpen = ref(false)
let asked = 0
async function search() {
  const mine = ++asked
  const q = query.value.trim().replace(/[%,()]/g, ' ')
  let read = (await backend()).from('document').select('id, number, title').eq('org_id', sopee.orgId.value!).eq('status', 'published')
  if (q) read = read.or(`number.ilike.%${q}%,title.ilike.%${q}%`)
  const { data } = await read.order('number').limit(50)
  if (mine !== asked) return
  const taken = new Set(ids())
  found.value = (data ?? []).filter((d) => !taken.has(d.id)).map((d) => ({ value: d.id, label: `${d.number} ${d.title}` }))
}
watch([query, pickerOpen], () => pickerOpen.value && search())
watch(adding, (v) => {
  if (!v.length) return
  change([...ids(), ...v.filter((id) => !ids().includes(id))].slice(0, MAX_STEPS))
  adding.value = []
})
</script>

<template>
  <div class="flex flex-col gap-2">
    <UiCard v-if="steps.length" as="ol" aria-label="Documents">
      <UiRow
        v-for="(s, i) in steps" :key="s.id" as="li" v-bind="manage ? dragItem(i) : {}"
        :icon="state(s, i).icon" :icon-class="state(s, i).tone" :label="`${s.document.number} ${s.document.title}`"
        :class="[over === i && dragging !== i && 'ring-[1.5px] ring-accent ring-inset', dragging === i && 'opacity-40', !state(s, i).open && 'text-ink-4']"
        :data-testid="`training-step-${s.document.number}`"
      >
        <template v-if="manage" #lead>
          <button
            type="button" v-bind="dragHandle(i, steps.length)"
            class="-ml-1 grid h-6 w-5 shrink-0 cursor-grab place-items-center rounded text-ink-5 hover:bg-surface-hover hover:text-ink-2 active:cursor-grabbing"
            :aria-label="`Reorder ${s.document.number}: drag, or press the up and down arrow keys`"
          ><GripVertical class="size-4" aria-hidden="true" /></button>
        </template>
        <template #hint><span v-if="state(s, i).sr !== undefined" class="sr-only">{{ state(s, i).sr }}</span>{{ state(s, i).hint }}</template>
        <UiButton
          v-if="state(s, i).quiz"
          size="sm" :variant="i === nextIndex ? 'primary' : 'default'" :to="`/training/${page.id}/${s.document.number}/quiz`"
          :aria-label="`Take the quiz on ${s.document.number}`"
        >Take quiz</UiButton>
        <UiButton
          v-else-if="state(s, i).open"
          size="sm" :variant="assigned && i === nextIndex ? 'primary' : assigned && s.doneAt ? 'ghost' : 'default'"
          :to="`/training/${page.id}/${s.document.number}`"
          :aria-label="`${reads(s) ? 'Read' : 'Open'} ${s.document.number}`"
        >{{ reads(s) ? 'Read' : 'Open' }}</UiButton>
        <UiButton
          v-if="manage && s.document.status === 'published'"
          size="sm" :variant="s.quiz ? 'default' : 'ghost'"
          :to="`/training/${page.id}/${s.document.number}/quiz/edit`" :aria-label="`${s.quiz ? 'Edit the quiz on' : 'Add a quiz to'} ${s.document.number}`"
        >{{ s.quiz ? 'Edit quiz' : 'Add quiz' }}</UiButton>
        <UiButton v-if="manage" size="sm" variant="ghost" icon :aria-label="`Remove ${s.document.number}`" @click="removeAt(i)"><Trash2 aria-hidden="true" /></UiButton>
      </UiRow>
    </UiCard>
    <p v-else class="rounded-xl bg-surface-well px-4 py-6 text-center text-[13px] text-ink-4 ring-[0.5px] ring-line-soft">
      {{ manage ? 'Add the published documents people should read, in the order they should read them.' : 'No documents yet.' }}
    </p>
    <div v-if="manage && steps.length < MAX_STEPS">
      <UiPicker
        v-model="adding" v-model:open="pickerOpen" v-model:query="query" :options="found" remote
        add-label="Add document" placeholder="Find a published document" no-match-label="No published documents match"
      />
    </div>
  </div>
</template>
