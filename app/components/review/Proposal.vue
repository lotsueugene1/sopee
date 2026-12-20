<script setup lang="ts">
import { PhPencilSimpleLine } from '@phosphor-icons/vue'
import type { Revision } from '#shared/types/sopee'

/** The "why" column for a change a person proposed directly, where there's no conversation to show. */
const { revision } = defineProps<{ revision: Revision }>()
const { timeAgo, clockTime } = useFormat()
</script>

<template>
  <UiTray title="Proposed change" meta="by a person, not from a conversation" :icon="PhPencilSimpleLine" class="min-h-0">
    <div class="flex gap-3 p-4">
      <UiAvatar :initials="revision.proposedBy?.initials ?? '?'" :size="32" />
      <div class="min-w-0">
        <p class="text-[13px] font-medium text-ink-1">{{ revision.proposedBy?.name ?? 'A former member' }}</p>
        <p class="text-[12px] text-ink-4">{{ revision.proposedBy?.role ? `${revision.proposedBy.role} · ` : '' }}{{ timeAgo(revision.createdAt) }} at {{ clockTime(revision.createdAt) }}</p>
        <blockquote class="mt-3 rounded-lg bg-surface-well px-3 py-2 text-[13px]/5 text-ink-2 ring-[0.5px] ring-line-soft">{{ revision.summary || 'No reason given.' }}</blockquote>
      </div>
    </div>
  </UiTray>
</template>
