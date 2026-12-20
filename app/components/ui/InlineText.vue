<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'

/*
 * Text that edits where it's shown, like a spreadsheet cell: click it (or focus it and press
 * Enter), type, then Enter or click away to save; Escape puts it back. It shows `value` again
 * whenever it isn't being edited, so a parent that refuses or cancels a change needs to do nothing.
 */
const { value, label, placeholder = 'Add', maxlength = 80, required = false, readonly = false, variant = 'cell' } = defineProps<{
  value: string
  /** What it is, for screen readers ("Job title for Linda Park") */
  label: string
  placeholder?: string
  maxlength?: number
  /** An empty value is put back instead of saved */
  required?: boolean
  readonly?: boolean
  /** `heading`: edited in place at the size of the text around it, wrapping like it */
  variant?: 'cell' | 'heading'
}>()
const emit = defineEmits<{ save: [value: string] }>()

const editing = ref(false)
const draft = ref('')
const input = useTemplateRef<HTMLInputElement | HTMLTextAreaElement>('input')
const button = useTemplateRef<HTMLElement>('button')

// Letters can reach past the line, so the field is as tall as they are and gives the difference back
function fit() {
  const el = input.value
  if (!(el instanceof HTMLTextAreaElement)) return
  el.style.height = 'auto'
  const tall = el.scrollHeight
  const line = parseFloat(getComputedStyle(el).lineHeight) || tall
  el.style.height = `${tall}px`
  el.style.marginBottom = `${Math.max(1, Math.round(tall / line)) * line - tall}px`
}

function start() {
  draft.value = value
  editing.value = true
  nextTick(() => {
    fit()
    input.value?.select()
  })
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
  <template v-if="variant === 'heading'">
    <span v-if="readonly">{{ value }}</span>
    <textarea
      v-else-if="editing" ref="input" v-model="draft" rows="1" class="sp-inline-heading" :maxlength="maxlength" :placeholder="placeholder" :aria-label="label"
      @input="fit" @keydown.enter.prevent="finish(true, true)" @keydown.esc.prevent.stop="finish(false, true)" @blur="finish(true, false)"
    />
    <span
      v-else ref="button" role="button" tabindex="0" class="sp-inline-heading-view"
      @click="start" @keydown.enter.prevent="start" @keydown.space.prevent="start"
    >{{ value }}</span>
  </template>
  <span v-else-if="readonly" class="block min-w-0 truncate text-[13px]" :class="value ? 'text-ink-2' : 'text-ink-4'">{{ value || '—' }}</span>
  <input
    v-else-if="editing" ref="input" v-model="draft" class="sp-cell" :maxlength="maxlength" :placeholder="placeholder" :aria-label="label"
    @keydown.enter.prevent="finish(true, true)" @keydown.esc.prevent.stop="finish(false, true)" @blur="finish(true, false)"
  >
  <button v-else ref="button" type="button" class="group/cell sp-cell" :aria-label="`${label}: ${value || 'none'}. Edit`" @click="start">
    <span class="min-w-0 flex-1 truncate" :class="!value && 'text-ink-4'">{{ value || placeholder }}</span>
    <Pencil class="size-3 shrink-0 text-ink-5 group-hover/cell:text-ink-3" aria-hidden="true" />
  </button>
</template>
