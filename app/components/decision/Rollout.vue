<script setup lang="ts">
import { PhRocketLaunch } from '@phosphor-icons/vue'
import type { Decision } from '#shared/types/sopee'

/** How far the decision has got: documents updated, when it applies, and who has read it, by team. */
const { decision } = defineProps<{ decision: Decision }>()
const sopee = useSopee()
const { calendarDay, today } = useFormat()

const rollout = computed(() => rolloutFor(decision, {
  revisions: sopee.revisions.value, documents: sopee.documents.value, members: sopee.members.value, changeSets: sopee.changeSets.value,
}, today()))

const STAGE: Record<string, { label: string; tone: 'idle' | 'warn' | 'info' | 'ok' | 'bad' }> = {
  none: { label: 'Not started', tone: 'idle' },
  in_review: { label: 'In review', tone: 'warn' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  in_force: { label: 'In force', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'bad' },
}
const share = (a: number, b: number) => (b ? a / b : 0)
</script>

<template>
  <UiTray title="Rollout" :icon="PhRocketLaunch">
    <template #actions><UiPill :tone="STAGE[rollout.stage]!.tone" dot>{{ STAGE[rollout.stage]!.label }}</UiPill></template>

    <p v-if="rollout.stage === 'none'" class="m-3.5 text-[12.5px]/[18px] text-pretty text-ink-3">
      Starts once the changes to the SOPs are sent for approval. Sopee then tracks each document until it’s published and who has read it.
    </p>

    <div v-else class="flex flex-col gap-4 p-3.5">
      <div>
        <p class="flex items-baseline justify-between text-[12.5px]/5">
          <span class="font-medium text-ink-2">Documents updated</span>
          <span class="font-mono text-ink-3 tabular-nums">{{ rollout.published }}/{{ rollout.documents }}</span>
        </p>
        <UiMeter :value="share(rollout.published, rollout.documents)" class="mt-1.5" />
        <ul class="mt-2 flex flex-col gap-1">
          <li v-for="c in rollout.changes" :key="c.revision.id" class="flex min-w-0 items-center gap-2 text-[12.5px]/5">
            <NuxtLink :to="`/review/${c.revision.ref}`" class="min-w-0 flex-1 truncate text-ink-2 hover:underline">{{ c.document.number }} {{ c.document.title }}</NuxtLink>
            <span v-if="c.version" class="shrink-0 font-mono text-[11.5px] text-ink-4">v{{ c.version.label }}</span>
            <UiStatusPill :status="c.revision.status" class="shrink-0" />
          </li>
        </ul>
        <p v-if="rollout.changeSet" class="mt-2 text-[12px]/4 text-ink-4">
          Part of <NuxtLink :to="`/review/${rollout.changeSet.ref}`" class="font-mono text-ink-3 hover:underline">{{ rollout.changeSet.ref }}</NuxtLink>: these publish together once every one is approved.
        </p>
      </div>

      <p v-if="rollout.effectiveOn" class="text-[12.5px]/5 text-ink-3">
        <template v-if="rollout.stage === 'in_review'">Set to take effect {{ calendarDay(rollout.effectiveOn) }}.</template>
        <template v-else-if="rollout.stage === 'scheduled'">Published; in force from {{ calendarDay(rollout.effectiveOn) }}. Until then the previous versions apply.</template>
        <template v-else-if="rollout.stage === 'in_force'">In force since {{ calendarDay(rollout.effectiveOn) }}.</template>
      </p>

      <div v-if="rollout.teams.length">
        <p class="flex items-baseline justify-between text-[12.5px]/5">
          <span class="font-medium text-ink-2">Read and confirmed</span>
          <span class="font-mono text-ink-3 tabular-nums">{{ rollout.acknowledged }}/{{ rollout.audience }}</span>
        </p>
        <p class="text-[12px]/4 text-ink-4">{{ rollout.needAcknowledgment.map((d) => d.number).join(', ') }} {{ rollout.needAcknowledgment.length === 1 ? 'asks' : 'ask' }} everyone to confirm they’ve read the new version.</p>
        <ul class="mt-2 flex flex-col gap-2">
          <li v-for="t in rollout.teams" :key="t.team" class="text-[12.5px]/5">
            <p class="flex items-baseline justify-between">
              <span class="text-ink-2">{{ t.team }}</span>
              <span class="font-mono text-[11.5px] tabular-nums" :class="t.acknowledged === t.total ? 'text-ok' : 'text-ink-4'">{{ t.acknowledged }}/{{ t.total }}</span>
            </p>
            <UiMeter :value="share(t.acknowledged, t.total)" class="mt-1" />
            <p v-if="t.waiting.length" class="mt-0.5 truncate text-[11.5px] text-ink-4" :title="t.waiting.map((m) => m.name).join(', ')">Waiting on {{ t.waiting.map((m) => m.name).join(', ') }}</p>
          </li>
        </ul>
      </div>
      <p v-else-if="rollout.published" class="text-[12px]/4 text-ink-4">None of these documents ask staff to confirm they’ve read them.</p>
    </div>
  </UiTray>
</template>
