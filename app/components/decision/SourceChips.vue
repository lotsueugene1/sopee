<script setup lang="ts">
import { MessagesSquare } from 'lucide-vue-next'

/** `change`: what the sources are for; `messageIds`: the messages it rests on */
const { change, messageIds } = defineProps<{ change: string; messageIds: string[] }>()
const focus = useSourceFocus()
const numbers = computed(() => (focus ? messageIds.map((id) => focus.numbers.value.get(id)).filter((n): n is number => !!n).sort((a, b) => a - b) : []))
const pressed = computed(() => focus?.on.value === change)
const list = SOURCE_LIST_ID
</script>

<template>
  <button
    v-if="focus && numbers.length" type="button" :aria-pressed="pressed" :aria-controls="list"
    :title="pressed ? 'Stop highlighting its source messages' : 'Highlight its source messages'"
    class="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full pr-1.5 pl-2 text-[12px] ring-[0.5px] transition-colors"
    :class="pressed ? 'bg-accent-soft font-medium text-accent-ink ring-accent-line' : 'text-ink-3 ring-line-field hover:bg-surface-hover'"
    @click="focus.toggle(change, messageIds)"
  >
    <MessagesSquare :size="13" aria-hidden="true" /> Sources
    <span class="flex gap-0.5">
      <span v-for="n in numbers" :key="n" class="flex h-4 min-w-4 items-center justify-center rounded-[4px] bg-surface-chip px-1 font-mono text-[10.5px] text-ink-3">{{ n }}</span>
    </span>
  </button>
</template>
