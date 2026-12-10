<script setup lang="ts">
import { Check, GripVertical, Plus, Trash2 } from 'lucide-vue-next'
import { DOCUMENT_OWNER, newId, stepName, type ApprovalMode, type ApprovalStep } from '#shared/workflow'
import type { PickerOption } from '~/components/ui/Picker.vue'

/** The ordered approval steps of one rule (or the default). Each step: who approves, and whether one or all of them must. */
const steps = defineModel<ApprovalStep[]>({ required: true })
const { people, scope, readonly = false, flagged = [] } = defineProps<{ people: PickerOption[]; scope: string; readonly?: boolean; flagged?: string[] }>()

const nameOf = (id: string) => people.find((o) => o.value === id)?.label
const autoName = (s: ApprovalStep) => stepName(s.approvers, s.mode, nameOf)

function move(from: number, to: number) {
  const next = [...steps.value]
  const [s] = next.splice(from, 1)
  next.splice(to, 0, s!)
  steps.value = next
}
const { item: dragItem, handle: dragHandle, dragging, over } = useDragSort(`steps-${scope}`, move)

const add = () => (steps.value = [...steps.value, { id: newId('step'), label: '', mode: 'all', approvers: [] }])
const removeAt = (i: number) => (steps.value = steps.value.filter((_, n) => n !== i))
const patch = (i: number, p: Partial<ApprovalStep>) => (steps.value = steps.value.map((s, n) => (n === i ? { ...s, ...p } : s)))

const MODES: { value: ApprovalMode; label: string }[] = [{ value: 'any', label: 'Any one approver' }, { value: 'all', label: 'All approvers' }]
/** "Both Priya Nair and James Chen must approve before the next step starts." */
function requirement(s: ApprovalStep, i: number) {
  const names = s.approvers.map((a) => (a === DOCUMENT_OWNER ? 'the SOP owner' : nameOf(a) ?? 'someone'))
  const then = i === steps.value.length - 1 ? 'it’s published' : 'the next step starts'
  const cap = (x: string) => x.replace(/^./, (c) => c.toUpperCase())
  if (s.mode === 'all') return names.length === 2 ? `Both ${names[0]} and ${names[1]} must approve before ${then}.` : `All ${names.length} must approve before ${then}.`
  return names.length === 2 ? `${cap(`either ${names[0]} or ${names[1]}`)} can approve, then ${then}.` : `Any one of the ${names.length} can approve, then ${then}.`
}
</script>

<template>
  <ol class="flex flex-col gap-2">
    <li
      v-for="(s, i) in steps" :key="s.id" v-bind="readonly ? {} : dragItem(i)"
      class="flex gap-2.5 rounded-lg bg-surface-well p-3 ring-[0.5px] ring-line-soft transition-[box-shadow,opacity]"
      :class="[flagged.includes(s.id) && '!ring-bad', over === i && dragging !== i && '!ring-[1.5px] !ring-accent', dragging === i && 'opacity-40']"
    >
      <button
        v-if="!readonly" type="button" v-bind="dragHandle(i, steps.length)"
        class="-ml-1 grid h-6 w-5 shrink-0 cursor-grab place-items-center rounded text-ink-5 hover:bg-surface-hover hover:text-ink-2 active:cursor-grabbing"
        :aria-label="`Reorder step ${i + 1}: drag, or press the up and down arrow keys`"
      ><GripVertical class="size-4" aria-hidden="true" /></button>
      <span class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface-card text-[11px] font-semibold text-ink-3 ring-[0.5px] ring-line-card">{{ i + 1 }}</span>
      <div class="flex min-w-0 flex-1 flex-col gap-2.5">
        <div class="flex items-center gap-2">
          <input
            v-if="!readonly" :value="s.label" maxlength="80" :aria-label="`Step ${i + 1} name`"
            :placeholder="autoName(s) || `Name this step (optional), e.g. ${i ? 'SOP owner' : 'Finance review'}`"
            class="-my-1 h-7 min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-[14px] font-medium text-ink-1 outline-none placeholder:text-ink-4 hover:bg-surface-hover focus:bg-surface-field focus:ring-[0.5px] focus:ring-ring"
            @input="patch(i, { label: ($event.target as HTMLInputElement).value })"
          >
          <span v-else class="flex-1 text-[14px] font-medium text-ink-1">{{ s.label || autoName(s) || `Step ${i + 1}` }}</span>
          <UiButton v-if="!readonly" size="sm" variant="ghost" icon :aria-label="`Remove step ${i + 1}`" @click="removeAt(i)"><Trash2 aria-hidden="true" /></UiButton>
        </div>
        <UiPicker
          :model-value="s.approvers" :options="people" :readonly="readonly" add-label="Add approver" placeholder="Find a person"
          empty-label="Nobody yet" :invalid="flagged.includes(s.id)" @update:model-value="(v: string[]) => patch(i, { approvers: v })"
        />
        <div v-if="s.approvers.length > 1" class="flex flex-col gap-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <span :id="`req-${s.id}`" class="text-[12.5px] text-ink-3">Approval requirement</span>
            <div v-if="!readonly" role="radiogroup" :aria-labelledby="`req-${s.id}`" class="inline-flex rounded-lg bg-surface-chip p-0.5 ring-[0.5px] ring-line-soft">
              <button
                v-for="m in MODES" :key="m.value" type="button" role="radio" :aria-checked="s.mode === m.value"
                class="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[12.5px] font-medium transition-colors"
                :class="s.mode === m.value ? 'bg-surface-card text-ink-1 shadow-card ring-[0.5px] ring-line-card' : 'text-ink-3 hover:text-ink-1'"
                @click="patch(i, { mode: m.value })"
              ><Check v-if="s.mode === m.value" class="size-3.5 text-accent" aria-hidden="true" />{{ m.label }}</button>
            </div>
            <span v-else class="text-[12.5px] font-medium text-ink-1">{{ s.mode === 'any' ? 'Any one approver' : 'All approvers' }}</span>
          </div>
          <p class="text-[12.5px] text-ink-4">{{ requirement(s, i) }}</p>
        </div>
      </div>
    </li>
  </ol>
  <button
    v-if="!readonly" type="button"
    class="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-ink-3 hover:bg-surface-hover hover:text-ink-1"
    @click="add"
  >
    <Plus class="size-4" aria-hidden="true" /> Add {{ steps.length ? 'another step' : 'a step' }}
  </button>
</template>
