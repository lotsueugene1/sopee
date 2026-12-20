<script setup lang="ts">
import { Archive, CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleSlash, CircleX, Clock3, Minus, PenLine, type LucideIcon } from 'lucide-vue-next'
import type { Tone } from '#shared/types/sopee'
import { toneInk } from '~/utils/tone'

/** `bare`: the icon alone, its word for screen readers and on hover, as in a grid; `decorative` leaves the word to the text beside it */
const { status, bare = false, decorative = false } = defineProps<{ status: string; bare?: boolean; decorative?: boolean }>()

// The words come from STATUS_LABEL, which the filters use too
const LOOK: Record<string, [Tone, LucideIcon]> = {
  detected: ['idle', CircleDashed],
  matched: ['info', CircleDot],
  drafted: ['info', CircleDot],
  pending: ['warn', Clock3],
  changes_requested: ['bad', CircleAlert],
  approved: ['ok', CircleCheck],
  published: ['ok', CircleCheck],
  rejected: ['bad', CircleX],
  draft: ['idle', PenLine],
  stale: ['idle', CircleSlash],
  dismissed: ['idle', CircleSlash],
  open: ['warn', Clock3],
  archived: ['idle', Archive],
  // Someone's training: done is quiet, so what still needs doing stands out
  not_started: ['idle', CircleDashed],
  in_progress: ['info', CircleDot],
  completed: ['neutral', CircleCheck],
  overdue: ['bad', CircleAlert],
  due_soon: ['warn', Clock3],
  not_assigned: ['idle', Minus],
  // A quiz attempt's
  passed: ['ok', CircleCheck],
  failed: ['bad', CircleX],
}

const entry = computed<[string, Tone, LucideIcon]>(() => [STATUS_LABEL[status] ?? status, ...(LOOK[status] ?? ['neutral', CircleDashed])])
</script>

<template>
  <span v-if="bare" class="inline-grid size-5 place-items-center align-middle" :style="{ color: toneInk(entry[1]) }" :title="decorative ? undefined : entry[0]">
    <component :is="entry[2]" class="size-4" :stroke-width="2.3" aria-hidden="true" />
    <span v-if="!decorative" class="sr-only">{{ entry[0] }}</span>
  </span>
  <UiPill v-else :tone="entry[1]" :icon="entry[2]">{{ entry[0] }}</UiPill>
</template>
