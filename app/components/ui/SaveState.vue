<script setup lang="ts">
import { CloudCheck, CloudOff, LoaderCircle } from 'lucide-vue-next'
import type { SaveState } from '~/composables/useDocumentEditing'

const LABEL: Record<SaveState, string> = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Not saved' }
/** Where saving as you type has got to */
const { state, error } = defineProps<{ state: SaveState; error?: string }>()
</script>

<template>
  <span
    class="flex items-center gap-1.5 text-[12px] text-ink-4 max-sm:sr-only" role="status" aria-live="polite"
    :class="state === 'error' && '!text-bad'" :title="state === 'error' ? error : undefined"
  >
    <LoaderCircle v-if="state === 'saving'" class="size-3.5 animate-spin" aria-hidden="true" />
    <CloudOff v-else-if="state === 'error'" class="size-3.5" aria-hidden="true" />
    <CloudCheck v-else class="size-3.5" aria-hidden="true" />
    {{ LABEL[state] }}
  </span>
</template>
