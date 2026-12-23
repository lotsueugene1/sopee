<script setup lang="ts">
import { PhArrowBendUpRight, PhChatsCircle } from '@phosphor-icons/vue'
import { MessagesSquare } from 'lucide-vue-next'
import { CHANGE_TYPES } from '#shared/workflow'
import { KIND_HINT, KIND_LABEL, sourceMessages } from '#shared/decisions'

const { timeAgo, calendarDay, today } = useFormat()
const route = useRoute()
const sopee = useSopee()

const decision = computed(() => sopee.decisionByRef(String(route.params.ref)))
if (!decision.value) throw createError({ statusCode: 404, statusMessage: 'Decision not found', fatal: true })
const conversation = computed(() => sopee.conversationById(decision.value?.conversationId) ?? null)
provideSourceFocus(() => (decision.value && conversation.value ? sourceMessages(decision.value, conversation.value.messages).map((m) => m.id) : []))
const overturnedBy = computed(() => sopee.decisionById(decision.value?.supersededBy))
const overturns = computed(() => sopee.decisions.value.filter((d) => d.supersededBy === decision.value?.id))

definePageMeta({ crumbs: ({ params, sopee }) => [{ label: 'Decisions', to: '/decisions' }, { label: sopee.decisionByRef(String(params.ref))?.ref ?? String(params.ref) }] })
useHead({ title: () => `${decision.value?.summary ?? 'Decision'} · Sopee` })

const KIND_TONE = { decision: 'accent', proposal: 'info', suggestion: 'idle' } as const
const effective = computed(() => {
  const on = decision.value?.effectiveOn
  if (!on) return null
  return on > today() ? `takes effect ${calendarDay(on)}` : `in force from ${calendarDay(on)}`
})
</script>

<template>
  <div v-if="decision" class="flex min-h-full flex-col px-4 pt-7 pb-6 sm:px-8">
    <UiPageHeader>
      <template #actions>
        <UiButton :to="`/agent?about=decision:${decision.ref}`" title="Ask Sopee Agent about this decision"><PhChatsCircle weight="fill" aria-hidden="true" /> <span class="max-sm:hidden">Ask</span></UiButton>
      </template>
    </UiPageHeader>

    <header class="flex min-w-0 flex-col gap-1">
      <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h1 class="min-w-0 text-[20px]/7 font-medium tracking-[-0.015em] text-pretty text-ink-1">{{ decision.summary }}</h1>
        <UiPill :tone="KIND_TONE[decision.kind]" :title="KIND_HINT[decision.kind]">{{ KIND_LABEL[decision.kind] }}</UiPill>
        <UiStatusPill :status="decision.status" />
        <UiSamplePill :at="decision.detectedAt" />
      </div>
      <p class="flex flex-wrap items-center gap-x-1.5 text-[13px]/5 tracking-[-0.005em] text-ink-3">
        <span class="font-mono text-[12px] text-ink-4">{{ decision.ref }}</span>
        <span aria-hidden="true">·</span>
        <span class="flex items-center gap-1.5"><BrandSource :kind="decision.source" :size="13" /> {{ decision.detectedBy === 'person' ? 'Added by a person' : `Detected in ${sourceLabel[decision.source]} ${decision.channel}` }}</span>
        <span aria-hidden="true">·</span>
        <span>{{ timeAgo(decision.detectedAt) }}</span>
        <template v-if="effective">
          <span aria-hidden="true">·</span>
          <span class="text-ink-2">{{ effective }}</span>
        </template>
      </p>
    </header>

    <p v-if="overturnedBy" class="mt-4 flex items-center gap-2 rounded-[10px] bg-surface-well px-3.5 py-2.5 text-[13px]/5 text-ink-2">
      <PhArrowBendUpRight :size="15" weight="fill" class="text-ink-4" aria-hidden="true" />
      Overturned by <NuxtLink :to="`/decisions/${overturnedBy.ref}`" class="font-mono text-[12px] font-medium text-ink-1 hover:underline">{{ overturnedBy.ref }}</NuxtLink>: {{ overturnedBy.summary }}
    </p>

    <div
      class="mt-6 grid gap-3 [grid-template-areas:'what'_'side']
        xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] xl:[grid-template-areas:'what_side']
        2xl:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]"
    >
      <div class="flex min-w-0 flex-col gap-3 [grid-area:what]">
        <UiTray :title="`What was ${decision.kind === 'decision' ? 'decided' : decision.kind === 'proposal' ? 'proposed' : 'suggested'}`">
          <div class="flex flex-col gap-3 p-3.5">
            <p class="text-[14px]/[21px] text-pretty text-ink-1">{{ decision.summary }}</p>
            <p v-if="decision.rationale" class="text-[13px]/5 text-pretty text-ink-3">{{ decision.rationale }}</p>
            <dl class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 border-t-[0.5px] border-line pt-3 text-[12.5px]/5">
              <dt class="text-ink-4">Kind of change</dt>
              <dd class="text-ink-2">{{ decision.changeType ? CHANGE_TYPES[decision.changeType].label : 'Not clear' }}</dd>
              <dt class="text-ink-4">Teams</dt>
              <dd class="flex flex-wrap gap-1"><UiPill v-for="t in decision.impactedTeams" :key="t">{{ t }}</UiPill><span v-if="!decision.impactedTeams.length" class="text-ink-3">None named</span></dd>
              <dt class="text-ink-4">Takes effect</dt>
              <dd class="text-ink-2">{{ decision.effectiveOn ? calendarDay(decision.effectiveOn) : 'Not said' }}</dd>
              <template v-if="decision.scopeNote">
                <dt class="text-ink-4">Applies to</dt>
                <dd class="text-ink-2">{{ decision.scopeNote }}</dd>
              </template>
              <dt class="text-ink-4">Confidence</dt>
              <dd class="flex items-center gap-2"><UiMeter :value="decision.confidence" class="w-16" /> <span class="font-mono text-[12px] tabular-nums text-ink-3">{{ percent(decision.confidence) }}</span></dd>
              <template v-if="overturns.length">
                <dt class="text-ink-4">Overturns</dt>
                <dd class="flex flex-wrap gap-x-2"><NuxtLink v-for="d in overturns" :key="d.id" :to="`/decisions/${d.ref}`" class="font-mono text-[12px] text-ink-2 hover:underline">{{ d.ref }}</NuxtLink></dd>
              </template>
            </dl>
          </div>
        </UiTray>
        <DecisionImpact :decision="decision" />
      </div>

      <div class="flex min-w-0 flex-col gap-3 [grid-area:side]">
        <DecisionAuthority :decision="decision" />
        <DecisionRollout :decision="decision" />
        <UiTray title="Source messages" :icon="MessagesSquare">
          <DecisionSources :decision="decision" :conversation="conversation" class="m-3.5" />
        </UiTray>
      </div>
    </div>
  </div>
</template>
