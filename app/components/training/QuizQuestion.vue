<script setup lang="ts">
import { ArrowDown, ArrowUp, CircleAlert, Copy, Ellipsis, GripVertical, Plus, Trash2, X } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { MAX_OPTIONS, OPTION_MAX, PROMPT_MAX, EXPLANATION_MAX, QUESTION_KINDS, problemOf, withKind, type QuestionKind, type QuizQuestion } from '#shared/quiz'

/** One question in the quiz builder. Any change to a drafted question counts as keeping it. */
const q = defineModel<QuizQuestion>({ required: true })
const { index, count, sections, handle } = defineProps<{ index: number; count: number; sections: { id: string; label: string }[]; handle?: Record<string, unknown> }>()
const emit = defineEmits<{ move: [by: -1 | 1]; duplicate: []; remove: [] }>()

const newId = () => crypto.randomUUID()
const problem = computed(() => (q.value.drafted ? null : problemOf(q.value)))
const kept = () => (q.value.drafted = false)
const setKind = (kind: QuestionKind) => {
  if (kind === q.value.kind) return
  q.value = { ...withKind(q.value, kind, newId), drafted: false }
}
const KIND_OPTIONS = (Object.keys(QUESTION_KINDS) as QuestionKind[]).map((k) => ({ value: k, label: QUESTION_KINDS[k].label, hint: QUESTION_KINDS[k].hint }))
const sectionOptions = computed(() => sections.map((s) => ({ value: s.id, label: s.label })))
function setSection(v: string[]) {
  q.value.sectionId = v[0] || null
  kept()
}
function markRight(id: string) {
  kept()
  q.value.options = q.value.options.map((o) => ({ ...o, correct: q.value.kind === 'multiple' ? (o.id === id ? !o.correct : o.correct) : o.id === id }))
}
function moveOption(i: number, by: -1 | 1) {
  kept()
  const next = [...q.value.options]
  next.splice(i + by, 0, next.splice(i, 1)[0]!)
  q.value.options = next
}
function addOption() {
  kept()
  q.value.options = [...q.value.options, { id: newId(), text: '', correct: false }]
}
function removeOption(i: number) {
  kept()
  q.value.options = q.value.options.filter((_, n) => n !== i)
}
const hint = computed(() => ({
  single: 'Select the right answer.',
  multiple: 'Select every right answer.',
  true_false: 'Select whether the statement is true or false.',
  order: 'List the steps in their right order. Each attempt mixes them up.',
}[q.value.kind]))
</script>

<template>
  <UiCard as="article" class="min-w-0" :aria-label="`Question ${index + 1}`" :data-testid="`quiz-question-${index + 1}`">
    <header class="flex items-center gap-2 border-b-[0.5px] border-line-soft py-2.5 pr-2.5 pl-2">
      <button
        type="button" v-bind="handle"
        class="grid h-8 w-6 shrink-0 cursor-grab place-items-center rounded-md text-ink-5 hover:bg-surface-hover hover:text-ink-2 active:cursor-grabbing"
        :aria-label="`Reorder question ${index + 1}: drag, or press the up and down arrow keys`"
      ><GripVertical class="size-4" aria-hidden="true" /></button>
      <span class="grid size-6 shrink-0 place-items-center rounded-md bg-surface-chip text-[12px] font-semibold text-ink-2">{{ index + 1 }}</span>
      <div class="w-[168px] shrink-0">
        <UiPicker :model-value="[q.kind]" :options="KIND_OPTIONS" single variant="field" :label="`Type of question ${index + 1}`" @update:model-value="(v) => v[0] && setKind(v[0] as QuestionKind)" />
      </div>
      <span class="flex-1" />
      <template v-if="q.drafted">
        <UiPill tone="info">Drafted</UiPill>
        <UiButton size="sm" @click="kept">Keep</UiButton>
      </template>
      <DropdownMenuRoot>
        <DropdownMenuTrigger class="sp-btn sp-btn-ghost sp-btn-sm sp-btn-icon" :aria-label="`More actions for question ${index + 1}`"><Ellipsis aria-hidden="true" /></DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-48 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
            <DropdownMenuItem :disabled="index === 0" class="sp-menu-item" @select="emit('move', -1)"><ArrowUp aria-hidden="true" /> Move up</DropdownMenuItem>
            <DropdownMenuItem :disabled="index === count - 1" class="sp-menu-item" @select="emit('move', 1)"><ArrowDown aria-hidden="true" /> Move down</DropdownMenuItem>
            <DropdownMenuItem class="sp-menu-item" @select="emit('duplicate')"><Copy aria-hidden="true" /> Duplicate</DropdownMenuItem>
            <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
            <DropdownMenuItem class="sp-menu-item !text-bad" @select="emit('remove')"><Trash2 aria-hidden="true" /> Delete question</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </header>

    <div class="flex flex-col gap-4 p-4">
      <div class="flex flex-col gap-1">
        <label :for="`prompt-${q.id}`" class="sp-label">{{ q.kind === 'true_false' ? 'Statement' : 'Question' }}</label>
        <textarea
          :id="`prompt-${q.id}`" v-model="q.prompt" rows="2" :maxlength="PROMPT_MAX" class="sp-field h-auto resize-y py-2 text-[14px]/5"
          :placeholder="q.kind === 'true_false' ? 'Returns are accepted within 30 days.' : 'What do you do first when…'" @input="kept"
        />
      </div>

      <fieldset class="flex flex-col gap-1.5">
        <legend class="sp-label mb-1">{{ q.kind === 'order' ? 'Steps' : 'Answers' }}</legend>
        <p class="mb-1 text-[12.5px] text-ink-4">{{ hint }}</p>
        <ol class="flex flex-col gap-1.5">
          <li v-for="(o, i) in q.options" :key="o.id" class="flex items-center gap-2">
            <span v-if="q.kind === 'order'" class="grid size-6 shrink-0 place-items-center rounded-md bg-surface-chip text-[12px] font-semibold text-ink-2" aria-hidden="true">{{ i + 1 }}</span>
            <input
              v-else :type="q.kind === 'multiple' ? 'checkbox' : 'radio'" :name="`right-${q.id}`" :checked="o.correct"
              class="size-4 shrink-0 accent-[var(--ok)]" :aria-label="`${o.text || `Answer ${i + 1}`} is right`" @change="markRight(o.id)"
            >
            <input
              v-model="o.text" :readonly="q.kind === 'true_false'" :maxlength="OPTION_MAX" :aria-label="`${q.kind === 'order' ? 'Step' : 'Answer'} ${i + 1}`"
              class="sp-field h-8 min-w-0 flex-1 text-[13.5px]" :class="o.correct && q.kind !== 'order' && 'ring-ok! bg-ok-soft'" :placeholder="q.kind === 'order' ? `Step ${i + 1}` : `Answer ${i + 1}`" @input="kept"
            >
            <template v-if="q.kind === 'order'">
              <UiButton size="sm" variant="ghost" icon :disabled="i === 0" :aria-label="`Move step ${i + 1} up`" @click="moveOption(i, -1)"><ArrowUp aria-hidden="true" /></UiButton>
              <UiButton size="sm" variant="ghost" icon :disabled="i === q.options.length - 1" :aria-label="`Move step ${i + 1} down`" @click="moveOption(i, 1)"><ArrowDown aria-hidden="true" /></UiButton>
            </template>
            <UiButton v-if="q.kind !== 'true_false' && q.options.length > 2" size="sm" variant="ghost" icon :aria-label="`Remove ${q.kind === 'order' ? 'step' : 'answer'} ${i + 1}`" @click="removeOption(i)"><X aria-hidden="true" /></UiButton>
          </li>
        </ol>
        <button
          v-if="q.kind !== 'true_false' && q.options.length < MAX_OPTIONS" type="button"
          class="mt-1 inline-flex h-8 w-fit items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-ink-3 hover:bg-surface-hover hover:text-ink-1" @click="addOption"
        ><Plus class="size-4" aria-hidden="true" /> Add {{ q.kind === 'order' ? 'step' : 'answer' }}</button>
      </fieldset>

      <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
        <div class="flex flex-col gap-1">
          <label :for="`why-${q.id}`" class="sp-label">Explanation <span class="font-normal normal-case text-ink-4">· shown with the results</span></label>
          <textarea :id="`why-${q.id}`" v-model="q.explanation" rows="2" :maxlength="EXPLANATION_MAX" class="sp-field h-auto resize-y py-2 text-[13px]/5" placeholder="Why the right answer is right" @input="kept" />
        </div>
        <div class="flex flex-col gap-1">
          <span class="sp-label" aria-hidden="true">From</span>
          <UiPicker
            :model-value="q.sectionId ? [q.sectionId] : []" :options="sectionOptions" single variant="field" label="From"
            none-label="The whole document" empty-label="The whole document" placeholder="Search sections" @update:model-value="setSection"
          />
        </div>
      </div>
    </div>

    <p v-if="problem" class="sp-card-foot flex items-start gap-2 text-[12.5px]/5 text-warn"><CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ problem }}</p>
    <p v-else-if="q.drafted" class="sp-card-foot text-[12.5px]/5 text-ink-3">Drafted by Sopee Agent from the document. Check it, then keep it, change it or delete it.</p>
  </UiCard>
</template>
