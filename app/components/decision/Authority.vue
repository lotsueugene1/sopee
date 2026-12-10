<script setup lang="ts">
import { PhCheckCircle, PhQuestion, PhSealCheck, PhWarningCircle } from '@phosphor-icons/vue'
import { canConfirm } from '#shared/authority'
import { needsConfirmation } from '#shared/decisions'
import type { Decision } from '#shared/types/sopee'

/** Whether the person who made the decision was allowed to, and settling it when they weren't. */
const { decision } = defineProps<{ decision: Decision }>()
const sopee = useSopee()
const { timeAgo } = useFormat()
const { notify } = useToast()

const verdict = computed(() => {
  const d = decision
  if (d.kind === 'suggestion') return { tone: 'idle', icon: PhQuestion, title: 'Nothing to check yet', body: 'This is only a suggestion. Sopee checks authority once someone proposes or decides it.' }
  if (d.confirmedAt) return { tone: 'ok', icon: PhSealCheck, title: `Confirmed by ${d.confirmedBy?.name ?? 'a former member'}`, body: d.authorityReason }
  if (d.authority === 'authorized') return { tone: 'ok', icon: PhCheckCircle, title: 'Within their authority', body: d.authorityReason }
  if (d.authority === 'unauthorized') return { tone: 'warn', icon: PhWarningCircle, title: 'Needs confirming', body: d.authorityReason }
  if (d.authority === 'unclear') return { tone: 'warn', icon: PhWarningCircle, title: 'Needs confirming', body: d.authorityReason }
  return { tone: 'idle', icon: PhQuestion, title: 'Not checked', body: 'Found before decision authority rules were in place.' }
})

const scope = computed(() => ({ teams: decision.impactedTeams, changeType: decision.changeType ?? null }))
const allowed = computed(() => {
  const me = sopee.me.value
  if (!me) return false
  return canConfirm(sopee.authorityRules.value, { userId: me.id, name: me.name, title: me.role ?? '', team: me.team, role: me.access }, scope.value)
})
const pending = computed(() => needsConfirmation(decision))
const canDismiss = computed(() => allowed.value && (decision.status === 'detected' || decision.status === 'matched'))

const busy = ref(false)
const dismissing = ref(false)
async function act(action: 'confirm' | 'dismiss' | 'restore') {
  busy.value = true
  const r = await sopee.reviewDecision(decision.id, action)
  busy.value = false
  notify(r.error ?? (action === 'confirm' ? `${decision.ref} confirmed. Changes can be drafted from it now` : action === 'dismiss' ? `${decision.ref} dismissed` : `${decision.ref} restored`))
}
</script>

<template>
  <UiTray title="Decision authority">
    <template #actions>
      <UiButton v-if="sopee.isAdmin.value" size="sm" variant="ghost" to="/settings?tab=authority">Rules</UiButton>
    </template>
    <div class="flex flex-col gap-3 p-3.5">
      <div class="flex items-start gap-2.5">
        <component :is="verdict.icon" :size="18" weight="fill" class="mt-px shrink-0" :class="{ 'text-ok': verdict.tone === 'ok', 'text-warn': verdict.tone === 'warn', 'text-ink-4': verdict.tone === 'idle' }" aria-hidden="true" />
        <div class="min-w-0">
          <p class="text-[13px]/5 font-medium text-ink-1">{{ verdict.title }}</p>
          <p v-if="verdict.body" class="mt-0.5 text-[12.5px]/[18px] text-pretty text-ink-3">{{ verdict.body }}</p>
          <p v-if="decision.confirmedAt" class="mt-1 text-[12px] text-ink-4">{{ timeAgo(decision.confirmedAt) }}</p>
        </div>
      </div>

      <dl v-if="decision.decidedBy" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t-[0.5px] border-line pt-3 text-[12.5px]/5">
        <dt class="text-ink-4">{{ decision.kind === 'proposal' ? 'Proposed by' : 'Decided by' }}</dt>
        <dd class="min-w-0 truncate text-ink-2">{{ decision.decidedBy.name }}<span v-if="decision.decidedBy.title" class="text-ink-4"> · {{ decision.decidedBy.title }}</span><span v-if="!decision.decidedBy.userId" class="text-warn"> · not a member</span></dd>
        <dt class="text-ink-4">Affects</dt>
        <dd class="text-ink-2">{{ decision.impactedTeams.join(', ') || 'No team named' }}</dd>
      </dl>

      <template v-if="decision.status === 'dismissed'">
        <p class="rounded-[8px] bg-surface-well px-3 py-2 text-[12.5px]/[18px] text-ink-3">Dismissed: Sopee won’t suggest changes from it.</p>
        <UiButton v-if="allowed" size="sm" :disabled="busy" @click="act('restore')">Restore</UiButton>
      </template>
      <template v-else-if="pending">
        <p v-if="!allowed" class="rounded-[8px] bg-surface-well px-3 py-2 text-[12.5px]/[18px] text-ink-3">An owner, an admin, or someone the rules allow to make this decision can confirm or dismiss it.</p>
        <div v-else class="flex flex-wrap gap-2">
          <UiButton size="sm" variant="primary" :disabled="busy" @click="act('confirm')"><PhSealCheck weight="fill" aria-hidden="true" /> Confirm decision</UiButton>
          <UiButton size="sm" :disabled="busy" @click="dismissing = true">Dismiss</UiButton>
        </div>
      </template>
      <UiButton v-else-if="canDismiss" size="sm" variant="ghost" class="self-start" :disabled="busy" title="Not a real change, or not one that stands" @click="dismissing = true">Dismiss</UiButton>
    </div>
    <UiConfirmDialog
      v-model:open="dismissing" :title="`Dismiss ${decision.ref}?`" confirm-label="Dismiss"
      description="It stays in the list as dismissed, with the conversation, and anyone allowed to settle it can restore it."
      @confirm="act('dismiss')"
    />
  </UiTray>
</template>
