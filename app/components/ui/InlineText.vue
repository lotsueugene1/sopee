<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'

/*
 * Text that edits where it's shown, like a spreadsheet cell: click it (or focus it and press
 * Enter), type, then Enter or click away to save; Escape puts it back. It shows `value` again
 * whenever it isn't being edited, so a parent that refuses or cancels a change needs to do nothing.
 */
const { value, label, placeholder = 'Add', maxlength = 80, required = false, readonly = false } = defineProps<{
  value: string
  /** What it is, for screen readers ("Job title for Linda Park") */
  label: string
  placeholder?: string
  maxlength?: number
  /** An empty value is put back instead of saved */
  required?: boolean
  readonly?: boolean
}>()
const emit = defineEmits<{ save: [value: string] }>()

const editing = ref(false)
const draft = ref('')
const input = useTemplateRef<HTMLInputElement>('input')
const button = useTemplateRef<HTMLButtonElement>('button')

function start() {
  draft.value = value
  editing.value = true
  nextTick(() => input.value?.select())
}
// Enter and Escape hand focus back to the cell; clicking away leaves it where the click put it
function finish(save: boolean, refocus: boolean) {
  if (!editing.value) return
  editing.value = false
  const next = draft.value.trim().replace(/\s+/g, ' ')
  if (save && next !== value && (next || !required)) emit('save', next)
  if (refocus) nextTick(() => button.value?.focus())
}
</script>

<template>
  <span v-if="readonly" class="block min-w-0 truncate text-[13px]" :class="value ? 'text-ink-2' : 'text-ink-4'">{{ value || '—' }}</span>
  <input
    v-else-if="editing" ref="input" v-model="draft" class="sp-cell" :maxlength="maxlength" :placeholder="placeholder" :aria-label="label"
    @keydown.enter.prevent="finish(true, true)" @keydown.esc.prevent.stop="finish(false, true)" @blur="finish(true, false)"
  >
  <button v-else ref="button" type="button" class="group/cell sp-cell" :aria-label="`${label}: ${value || 'none'}. Edit`" @click="start">
    <span class="min-w-0 flex-1 truncate" :class="!value && 'text-ink-4'">{{ value || placeholder }}</span>
    <Pencil class="size-3 shrink-0 text-ink-5 group-hover/cell:text-ink-3" aria-hidden="true" />
  </button>
</template>
