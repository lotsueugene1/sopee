<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleSlash, CircleX, Clock3, PenLine, type LucideIcon } from 'lucide-vue-next'
import type { Tone } from '#shared/types/sopee'

const { status } = defineProps<{ status: string }>()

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
}

const entry = computed<[string, Tone, LucideIcon]>(() => [STATUS_LABEL[status] ?? status, ...(LOOK[status] ?? ['neutral', CircleDashed])])
</script>

<template>
  <UiPill :tone="entry[1]" :icon="entry[2]">{{ entry[0] }}</UiPill>
</template>
