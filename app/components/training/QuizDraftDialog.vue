<script setup lang="ts">
import { DIFFICULTY, DRAFT_COUNTS, QUESTION_KINDS, type Difficulty, type QuestionKind } from '#shared/quiz'
import type { QuizDraftAsk } from '~/composables/useQuiz'

/** What Sopee Agent drafts from the document: how many questions, how hard, which types, with explanations or not */
const open = defineModel<boolean>('open', { default: false })
const { document, room, busy = false } = defineProps<{ document: string; room: number; busy?: boolean }>()
const emit = defineEmits<{ draft: [ask: QuizDraftAsk] }>()

const count = ref<number>(10)
const difficulty = ref<Difficulty>('medium')
const kinds = ref<QuestionKind[]>(['single', 'multiple', 'true_false'])
const explanations = ref(true)
const counts = computed(() => DRAFT_COUNTS.filter((n) => n <= Math.max(room, DRAFT_COUNTS[0])))
watch(counts, (c) => {
  if (!c.includes(count.value as never)) count.value = c[c.length - 1]!
}, { immediate: true })
const error = ref('')
function submit() {
  if (!kinds.value.length) {
    error.value = 'Choose at least one type of question'
    return
  }
  error.value = ''
  emit('draft', { count: Math.min(count.value, room), difficulty: difficulty.value, kinds: kinds.value, explanations: explanations.value })
}
</script>

<template>
  <UiDialog v-model:open="open" title="Draft questions with Sopee Agent" :description="`From ${document}. They join the quiz as drafts for you to check.`" :width="560">
    <form id="quiz-draft" class="flex flex-col gap-5 overflow-y-auto p-4" @submit.prevent="submit">
      <fieldset class="flex flex-col gap-2">
        <legend class="sp-label mb-1.5">How many questions</legend>
        <div class="flex flex-wrap gap-2">
          <UiChoiceCard v-for="n in counts" :key="n" v-model="count" :value="n" name="quiz-count" :title="String(n)" class="min-w-16" />
        </div>
      </fieldset>
      <fieldset class="flex flex-col gap-2">
        <legend class="sp-label mb-1.5">Difficulty</legend>
        <div class="grid gap-2 sm:grid-cols-3">
          <UiChoiceCard v-for="(d, key) in DIFFICULTY" :key="key" v-model="difficulty" :value="key" name="quiz-difficulty" :title="d.label" :hint="d.hint" />
        </div>
      </fieldset>
      <fieldset class="flex flex-col gap-2">
        <legend class="sp-label mb-1.5">Types of question</legend>
        <div class="grid gap-2 sm:grid-cols-2">
          <UiChoiceCard v-for="(k, key) in QUESTION_KINDS" :key="key" v-model="kinds" type="checkbox" :value="key" name="quiz-kinds" :title="k.label" :hint="k.hint" />
        </div>
        <p v-if="error" role="alert" class="text-[12.5px] text-bad">{{ error }}</p>
      </fieldset>
      <label class="flex items-start gap-2.5 text-[13px]">
        <input v-model="explanations" type="checkbox" class="mt-0.5 size-4 shrink-0 accent-[var(--accent)]">
        <span><span class="font-medium text-ink-1">Write explanations</span><span class="block text-[12px]/4 text-ink-4">Why each right answer is right, shown with the results.</span></span>
      </label>
    </form>
    <template #footer>
      <UiButton :disabled="busy" @click="open = false">Cancel</UiButton>
      <UiButton type="submit" form="quiz-draft" variant="primary" :disabled="busy">{{ busy ? 'Drafting…' : `Draft ${Math.min(count, room)} questions` }}</UiButton>
    </template>
  </UiDialog>
</template>
