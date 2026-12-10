<script setup lang="ts">
import { FileAudio, Video } from 'lucide-vue-next'
import type { LogoName } from './logos.generated'

/** Where a conversation came from. Meetings show their platform's mark when it is known. */
const { kind, size = 18 } = defineProps<{ kind: string; size?: number }>()

const LOGOS: Record<string, LogoName> = { slack: 'slack', teams: 'teams', zoom: 'zoom', google_meet: 'google_meet' }
const mark = computed(() => (LOGOS[kind] ? ([LOGOS[kind], SOURCE_LABEL[kind as keyof typeof SOURCE_LABEL]] as const) : null))
</script>

<template>
  <BrandLogo v-if="mark" :name="mark[0]" :size="size" :label="mark[1]" />
  <Video v-else-if="kind === 'meeting'" :size="size" class="shrink-0 text-ink-3" aria-label="Meeting" role="img" />
  <FileAudio v-else :size="size" class="shrink-0 text-ink-3" aria-label="Transcript" role="img" />
</template>
