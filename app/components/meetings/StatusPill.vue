<script setup lang="ts">
import { Ban, CircleCheck, CircleDashed, CircleDot, CircleMinus, CircleX, Clock3, Hourglass, LogOut, Trash2, type LucideIcon } from 'lucide-vue-next'
import type { Meeting, Tone } from '#shared/types/sopee'

const { meeting } = defineProps<{ meeting: Pick<Meeting, 'status' | 'conversationId' | 'transcriptDeletedAt'> & { recording?: boolean } }>()

// The words come from MEETING_STATE_LABEL, which the filters use too
const LOOK: Record<MeetingState, [Tone, LucideIcon]> = {
  requested: ['info', CircleDashed],
  joining: ['info', CircleDot],
  waiting_room: ['warn', Clock3],
  recording: ['bad', CircleDot],
  processing: ['info', Hourglass],
  done: ['ok', CircleCheck],
  failed: ['bad', CircleX],
  left: ['idle', LogOut],
  cancelled: ['idle', Ban],
  no_transcript: ['idle', CircleMinus],
  transcript_deleted: ['idle', Trash2],
  not_transcribed: ['bad', CircleX],
}

const entry = computed<[string, Tone, LucideIcon]>(() => {
  const state = meetingState(meeting)
  return [MEETING_STATE_LABEL[state] ?? state, ...(LOOK[state] ?? ['neutral', CircleDashed])]
})
</script>

<template>
  <UiPill :tone="entry[1]" :icon="entry[2]">{{ entry[0] }}</UiPill>
</template>
