<script setup lang="ts">
import type { Conversation, Decision } from '#shared/types/sopee'
import { ROLE_LABEL, sourceMessages } from '#shared/decisions'

// Null when there's no conversation the reader can open
const { decision, conversation } = defineProps<{ decision: Decision; conversation: Conversation | null }>()
const { clockTime, shortDate } = useFormat()

const sources = computed(() => (conversation ? sourceMessages(decision, conversation.messages) : []))
// Numbered, and highlighted for the change chosen, on a page whose changes point at them
const focus = useSourceFocus()
const listId = focus ? SOURCE_LIST_ID : undefined
const roleOf = computed(() => new Map([...(decision.decidedMessageId ? [[decision.decidedMessageId, 'decided'] as const] : []), ...decision.evidence.map((e) => [e.messageId, e.role] as const)]))
/** Where each message was said: its meeting, or the conversation in Slack */
const link = computed(() => (conversation?.meetingId ? `/meetings/${conversation.meetingId}` : conversation?.externalUrl ?? null))
const elsewhere = computed(() => !!link.value && /^https:/.test(link.value))
</script>

<template>
  <p v-if="!conversation" class="text-[12.5px] text-ink-3">The conversation behind this decision isn’t available.</p>
  <p v-else-if="!sources.length && conversation.contentDeleted" class="rounded-md bg-surface-well px-3 py-2 text-[12px]/5 text-ink-3">
    <span class="font-medium text-ink-2">{{ conversation.source === 'slack' ? 'Messages deleted.' : 'Transcript deleted.' }}</span> {{ conversation.contentDeleted.note }}, {{ shortDate(conversation.contentDeleted.at) }}. The decision and its changes are kept.
  </p>
  <ul v-else :id="listId" class="flex flex-col gap-2" aria-label="Source messages">
    <li
      v-for="m in sources" :id="focus ? sourceElementId(m.id) : undefined" :key="m.id" :aria-current="focus?.lit.value.has(m.id) || undefined"
      class="rounded-md px-3 py-2 text-[12px]/5 text-ink-2 ring-[0.5px] transition-colors"
      :class="focus?.lit.value.has(m.id) ? 'bg-accent-soft ring-accent-line' : 'bg-surface-well ring-transparent'"
    >
      <span v-if="focus" class="mr-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-[4px] bg-surface-chip px-1 align-[1px] font-mono text-[10.5px] text-ink-3">{{ focus.numbers.value.get(m.id) }}</span>
      <span class="font-medium text-ink-1">{{ m.author.name }}</span>
      <span class="text-ink-4"> · {{ clockTime(m.at) }}<template v-if="roleOf.get(m.id) && roleOf.get(m.id) !== 'context'"> · {{ ROLE_LABEL[roleOf.get(m.id)!] }}</template></span>
      <p class="mt-0.5">{{ m.text }}</p>
      <NuxtLink
        v-if="link" :to="link" :target="elsewhere ? '_blank' : undefined" :rel="elsewhere ? 'noopener' : undefined"
        class="mt-1.5 inline-flex items-center gap-1 font-medium text-ink-2 hover:text-ink-1 hover:underline"
      >
        <BrandSource :kind="conversation.source" :size="12" />{{ conversation.title || conversation.channel }}<span v-if="elsewhere" class="sr-only"> (opens in a new tab)</span>
      </NuxtLink>
    </li>
  </ul>
</template>
