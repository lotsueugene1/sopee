<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next'
import type { Conversation, Decision } from '#shared/types/sopee'
import { KIND_LABEL, ROLE_LABEL } from '#shared/decisions'

const { clockTime, shortDate } = useFormat()

const { conversation, decision } = defineProps<{ conversation: Conversation; decision: Decision }>()
const evidence = computed(() => new Set(decision.evidenceMessageIds))
/** What each message did on the way to the decision */
const roleOf = computed(() => new Map(decision.evidence.map((e) => [e.messageId, e.role])))
const label = (id: string) => {
  const role = roleOf.value.get(id)
  return role && role !== 'context' ? ROLE_LABEL[role] : 'Cited as evidence'
}
</script>

<template>
  <UiTray :title="`${sourceLabel[conversation.source]} conversation`" :meta="conversation.channel" class="min-h-0">
    <template #icon><BrandSource :kind="conversation.source" :size="15" /></template>

    <p v-if="!conversation.messages.length && conversation.contentDeleted" class="m-3 rounded-[10px] bg-surface-well px-3.5 py-3 text-[12.5px]/[18px] text-ink-3">
      <span class="font-medium text-ink-2">{{ conversation.source === 'slack' ? 'Messages deleted.' : 'Transcript deleted.' }}</span> {{ conversation.contentDeleted.note }}, {{ shortDate(conversation.contentDeleted.at) }}. The decision and this change are kept.
    </p>
    <ol v-else class="sp-scroll flex flex-1 flex-col gap-4 px-4 py-4" aria-label="Messages">
      <li v-for="m in conversation.messages" :key="m.id" class="flex gap-3">
        <UiAvatar :initials="m.author.initials" :size="30" />
        <div class="min-w-0 flex-1">
          <p class="flex items-baseline gap-2">
            <span class="text-[13px] font-medium text-ink-1">{{ m.author.name.split(' ')[0] }}</span>
            <time :datetime="m.at" class="text-[11px] text-ink-4">{{ clockTime(m.at) }}</time>
          </p>
          <p
            class="mt-1 rounded-[10px] rounded-tl-sm px-3 py-2 text-[13px]/5 text-ink-2"
            :class="evidence.has(m.id) ? 'bg-accent-soft ring-[0.5px] ring-accent-line' : 'bg-surface-well'"
          >{{ m.text }}</p>
          <p v-if="evidence.has(m.id)" class="mt-1 text-[11px]" :class="roleOf.get(m.id) === 'decided' ? 'font-medium text-accent-ink' : 'text-accent-ink'">{{ label(m.id) }}</p>
        </div>
      </li>
    </ol>

    <div class="m-3 mt-0 rounded-[10px] bg-accent-soft p-3.5 ring-[0.5px] ring-accent-line">
      <p class="flex items-center gap-2 text-[13px] font-medium text-ink-1">
        <Sparkles class="size-4 text-accent" aria-hidden="true" /> Detected {{ KIND_LABEL[decision.kind].toLowerCase() }}
      </p>
      <blockquote class="mt-1.5 text-[13px]/5 text-ink-2">“{{ decision.quote }}”</blockquote>
    </div>
  </UiTray>
</template>
