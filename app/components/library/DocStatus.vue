<script setup lang="ts">
import { Archive, CircleAlert, CircleCheck, CircleDashed, CalendarClock, Clock3, PenLine } from 'lucide-vue-next'
import type { SopDocument } from '#shared/types/sopee'

const { document } = defineProps<{ document: SopDocument }>()
const { today } = useFormat()
const s = computed(() => standing(document, today()))
const ICON = { archived: Archive, draft: PenLine, in_review: Clock3, changes_requested: CircleAlert, scheduled: CalendarClock, review_overdue: CircleAlert, review_due: Clock3, published: CircleCheck }
</script>

<template>
  <UiPill :tone="STANDING[s].tone" :icon="ICON[s] ?? CircleDashed">{{ STANDING[s].label }}</UiPill>
</template>
