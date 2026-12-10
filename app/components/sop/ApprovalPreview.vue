<script setup lang="ts">
import { Check, Settings2, TriangleAlert, UserRound } from 'lucide-vue-next'
import type { ApprovalPreview } from '~/composables/useApprovalPreview'

/** Who a change will go to, step by step, as the approval rules route it. */
const { preview, effectiveOn = null, ownerless = false, empty = 'Choose an SOP to see who approves.' } = defineProps<{
  preview: ApprovalPreview | null
  effectiveOn?: string | null
  /** The document has no owner, which can leave an owner step with nobody */
  ownerless?: boolean
  empty?: string
}>()
const { members, isAdmin } = useSopee()
const { calendarDay } = useFormat()
const memberById = computed(() => new Map(members.value.map((m) => [m.id, m])))
</script>

<template>
  <div class="flex flex-col gap-3" aria-live="polite">
    <template v-if="preview">
      <p class="text-[12.5px]/5 text-ink-3">
        <template v-if="preview.rule">Rule {{ preview.index }}, <strong class="font-medium text-ink-1">{{ preview.rule.name || `Rule ${preview.index}` }}</strong>, applies: {{ preview.reason?.replace(/^./, (c) => c.toLowerCase()) }}.</template>
        <template v-else>No rule matches, so the <strong class="font-medium text-ink-1">default</strong> applies.</template>
      </p>
      <ol v-if="preview.stages.length" class="flex flex-col gap-3">
        <li v-for="(s, n) in preview.stages" :key="s.stepId" class="flex gap-2.5">
          <span class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface-card text-[11px] font-semibold text-ink-3 ring-[0.5px] ring-line-card">{{ n + 1 }}</span>
          <div class="min-w-0">
            <p class="text-[12.5px] font-medium text-ink-1">{{ s.label }}</p>
            <p v-if="s.approvers.length > 1" class="text-[11.5px] text-ink-4">{{ s.mode === 'any' ? 'Any one of them' : 'All of them' }}</p>
            <ul class="mt-1 flex flex-col gap-1">
              <li v-for="a in s.approvers" :key="a" class="flex items-center gap-1.5 text-[12.5px] text-ink-2">
                <UiAvatar :initials="memberById.get(a)?.initials ?? '?'" :size="20" /> {{ memberById.get(a)?.name ?? 'Unknown' }}
              </li>
            </ul>
            <p v-if="s.note" class="mt-1 text-[11.5px]/4 text-ink-4">{{ s.note }}.</p>
          </div>
        </li>
        <li class="flex gap-2.5 text-[12.5px] text-ink-3">
          <span class="grid size-5 shrink-0 place-items-center rounded-full bg-ok-soft text-ok"><Check class="size-3" aria-hidden="true" /></span> Published as a new version{{ effectiveOn ? `, in force from ${calendarDay(effectiveOn)}` : '' }}
        </li>
      </ol>
      <p v-else class="flex items-start gap-1.5 text-[12.5px] text-warn">
        <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> Nobody can approve this under the current rules{{ ownerless ? ' (this document has no owner)' : '' }}.
      </p>
      <p class="text-[11.5px]/4 text-ink-4">Each step starts once the one before it approves. The last step signs it as approved; earlier steps sign it as reviewed.</p>
      <NuxtLink v-if="isAdmin" to="/settings?tab=workflows" class="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-3 hover:text-ink-1">
        <Settings2 class="size-3.5" aria-hidden="true" /> Edit approval rules
      </NuxtLink>
    </template>
    <p v-else class="flex items-center gap-1.5 text-[12.5px] text-ink-4"><UserRound class="size-3.5" aria-hidden="true" /> {{ empty }}</p>
  </div>
</template>
