<script setup lang="ts">
import { CalendarClock, Check, ChevronDown, Info, MessagesSquare, PencilLine, Sparkles, Users, Workflow } from 'lucide-vue-next'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger, TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui'
import { PhSealCheck } from '@phosphor-icons/vue'
import type { Conversation, Decision, Revision } from '#shared/types/sopee'
import { SIGNATURE_MEANING } from '#shared/library'

const { clockTime, calendarDay, today, shortDate } = useFormat()
const myName = computed(() => useSopee().me.value?.name ?? 'you')

const { revision, decision, conversation, viewerId = '', isAdmin = false, canEdit = false, busy = false, publishedLabel = null } = defineProps<{
  revision: Revision
  /** Null when a person proposed the change directly */
  decision: Decision | null
  conversation: Conversation | null
  viewerId?: string
  isAdmin?: boolean
  canEdit?: boolean
  busy?: boolean
  /** The label of the version this change became, once published */
  publishedLabel?: string | null
}>()
const emit = defineEmits<{ approve: [mode: 'approve' | 'approve_all']; edit: []; requestChanges: [] }>()

const open = computed(() => revision.status === 'pending' || revision.status === 'changes_requested')
const pending = computed(() => revision.approvers.filter((a) => a.action === 'pending'))
const currentStage = computed(() => Math.min(...pending.value.map((a) => a.stage ?? 1)))
const myTurn = computed(() => pending.value.some((a) => a.person.id === viewerId && (a.stage ?? 1) === currentStage.value))
/** Who still has to approve after the viewer's own approval (an "any one" stage ends with it). */
const remainingAfterMine = computed(() => pending.value.filter((a) => !((a.stage ?? 1) === currentStage.value && (a.person.id === viewerId || a.mode === 'any'))))
const waitingFor = computed(() => pending.value.filter((a) => (a.stage ?? 1) === currentStage.value).map((a) => a.person.name))
const othersPending = computed(() => [...new Set(pending.value.filter((a) => a.person.id !== viewerId).map((a) => a.person.name))])
// The rules can stop people approving changes they proposed (the database refuses it too)
const ownChange = computed(() => !!viewerId && revision.proposedBy?.id === viewerId && !revision.selfApproval)
const canRequestChanges = computed(() => open.value && (isAdmin || revision.approvers.some((a) => a.person.id === viewerId)))
const stages = computed(() => {
  const by = new Map<number, typeof revision.approvers>()
  for (const a of revision.approvers) by.set(a.stage ?? 1, [...(by.get(a.stage ?? 1) ?? []), a])
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([n, list]) => ({ n, label: list[0]?.stageLabel || 'Approval', mode: list[0]?.mode ?? 'all', list }))
})
const list = (names: string[]) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const sources = computed(() => (conversation && decision ? conversation.messages.filter((m) => decision.evidenceMessageIds.includes(m.id)) : []))
const tally = computed(() => approvalTally(revision.approvers))

const stageMeta = computed(() => {
  if (revision.status === 'draft') return 'Not sent yet'
  if (!open.value || stages.value.length < 2) return `${tally.value.done} of ${tally.value.needed} approved`
  const i = stages.value.findIndex((st) => st.n === currentStage.value)
  return `Stage ${i + 1} of ${stages.value.length} · ${stages.value[i]?.label ?? ''}`
})

// The last stage signs it as approved; earlier stages sign it as reviewed (21 CFR 11.50: what each signature means)
const lastStage = computed(() => Math.max(1, ...revision.approvers.map((a) => a.stage ?? 1)))
const myMeaning = computed(() => (currentStage.value >= lastStage.value ? 'approval' : 'review'))
const signature = (a: Revision['approvers'][number]) =>
  `${SIGNATURE_MEANING[a.meaning ?? ((a.stage ?? 1) >= lastStage.value ? 'approval' : 'review')]} · signed ${a.signedName ?? a.actedBy?.name ?? a.person.name}${a.actedAt ? ` · ${shortDate(a.actedAt)}` : ''}`
const whole = computed(() => revision.kind === 'document')

/** Why Sopee took someone off a step, without their name twice: "Aisha Bello is now a viewer" under Aisha Bello reads "Now a viewer" */
function reason(a: Revision['approvers'][number]): string {
  const note = a.note ?? ''
  const own = `${a.person.name} is `
  return note.startsWith(own) && note.length > own.length ? note.charAt(own.length).toUpperCase() + note.slice(own.length + 1) : note
}

const actionTone = { pending: 'warn', approved: 'ok', changes_requested: 'bad', rejected: 'bad', skipped: 'idle' } as const
const actionLabel = { pending: 'Pending', approved: 'Approved', changes_requested: 'Changes requested', rejected: 'Rejected', skipped: 'Not needed' } as const
</script>

<template>
  <UiTray title="Review" :meta="stageMeta" :icon="PhSealCheck" class="min-h-0">
    <div class="sp-scroll min-h-0 flex-1">
      <div class="m-3 rounded-[10px] bg-accent-soft p-3.5 ring-[0.5px] ring-accent-line">
        <p class="flex items-center gap-2 text-[13px] font-medium text-ink-1">
          <template v-if="decision"><Sparkles class="size-4 text-accent" aria-hidden="true" /> AI summary</template>
          <template v-else><PencilLine class="size-4 text-accent" aria-hidden="true" /> Why {{ revision.proposedBy?.name?.split(' ')[0] ?? 'they' }} proposed it</template>
        </p>
        <p class="mt-1.5 text-[13px]/5 text-ink-2">{{ revision.summary || 'No reason given.' }}</p>
      </div>

      <div v-if="decision" class="sp-card-row flex items-center gap-3">
        <span class="flex items-center gap-1.5 text-[13px] font-medium text-ink-1">
          Confidence
          <TooltipProvider :delay-duration="150">
            <TooltipRoot>
              <TooltipTrigger class="text-ink-4 hover:text-ink-1" aria-label="About confidence"><Info class="size-3.5" aria-hidden="true" /></TooltipTrigger>
              <TooltipPortal>
                <TooltipContent :side-offset="6" class="z-50 max-w-60 rounded-md bg-ink-1 px-2.5 py-1.5 text-[12px]/4 text-surface-app shadow-pop">
                  How sure the model is that this conversation contains a final decision and that this section is the one it changes. Below 70% a decision is held for triage instead of drafted.
                </TooltipContent>
              </TooltipPortal>
            </TooltipRoot>
          </TooltipProvider>
        </span>
        <UiMeter :value="decision!.confidence" label="Confidence" class="flex-1" />
        <UiPill tone="accent" class="tabular-nums">{{ percent(decision!.confidence) }}</UiPill>
      </div>

      <CollapsibleRoot v-if="decision" class="sp-card-row" :default-open="false">
        <CollapsibleTrigger class="group flex w-full items-center gap-2.5 text-left">
          <MessagesSquare class="size-4 text-ink-4" aria-hidden="true" />
          <span class="flex-1 text-[13px] font-medium text-ink-1">Source messages</span>
          <UiPill class="tabular-nums">{{ sources.length }}</UiPill>
          <ChevronDown class="size-4 text-ink-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent class="overflow-hidden">
          <ul class="mt-3 flex flex-col gap-2">
            <li v-for="m in sources" :key="m.id" class="rounded-md bg-surface-well px-3 py-2 text-[12px]/5 text-ink-2">
              <span class="font-medium text-ink-1">{{ m.author.name }}</span>
              <span class="text-ink-4"> · {{ clockTime(m.at) }}</span>
              <p class="mt-0.5">{{ m.text }}</p>
            </li>
          </ul>
        </CollapsibleContent>
      </CollapsibleRoot>

      <div v-if="decision?.impactedTeams.length" class="sp-card-row flex flex-wrap items-center gap-2.5">
        <Users class="size-4 text-ink-4" aria-hidden="true" />
        <span class="mr-auto text-[13px] font-medium text-ink-1">Impacted teams</span>
        <UiPill v-for="t in decision!.impactedTeams" :key="t">{{ t }}</UiPill>
      </div>

      <!-- Approvers should know when it applies before they sign off -->
      <div class="sp-card-row flex items-center gap-2.5">
        <CalendarClock class="size-4 text-ink-4" aria-hidden="true" />
        <span class="mr-auto text-[13px] font-medium text-ink-1">Takes effect</span>
        <span class="text-[13px]" :class="revision.effectiveOn && revision.effectiveOn > today() ? 'text-ink-1' : 'text-ink-3'">
          {{ revision.effectiveOn ? calendarDay(revision.effectiveOn) : revision.status === 'published' ? 'When it was published' : 'When published' }}
        </span>
      </div>

      <p v-if="!revision.approvers.length" class="sp-card-row flex items-start gap-2.5 text-[12.5px]/5 text-ink-3">
        <Workflow class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" /> Your approval rules choose who approves it when it’s sent.
      </p>
      <CollapsibleRoot v-else class="sp-card-row" default-open>
        <CollapsibleTrigger class="group flex w-full items-center gap-2.5 text-left">
          <Workflow class="size-4 text-ink-4" aria-hidden="true" />
          <span class="flex-1 text-[13px] font-medium text-ink-1">Approval chain</span>
          <span class="text-[12px] text-ink-4 tabular-nums">{{ tally.done }}/{{ tally.needed }} approved</span>
          <ChevronDown class="size-4 text-ink-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent class="overflow-hidden">
          <ol class="mt-3 flex flex-col gap-3">
            <li v-for="(st, si) in stages" :key="st.n" class="relative">
              <p class="mb-1.5 flex items-center gap-2 text-[11px] font-medium tracking-[0.02em] text-ink-4 uppercase">
                <span class="grid size-4 place-items-center rounded-full text-[10px] tabular-nums" :class="open && st.n === currentStage ? 'bg-accent text-white' : 'bg-surface-raised text-ink-3'">{{ si + 1 }}</span>
                {{ st.label }}<span v-if="st.list.length > 1" class="font-normal normal-case tracking-normal">· {{ st.mode === 'any' ? 'any one of' : 'all of' }}</span>
              </p>
              <ul class="flex flex-col gap-2 border-l border-line-tree pl-4 ml-2">
                <li v-for="a in st.list" :key="a.person.id" class="flex gap-2.5">
                  <UiAvatar :initials="a.person.initials" :size="28" />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-[13px] font-medium text-ink-1">{{ a.person.name }}<span v-if="a.person.id === viewerId" class="font-normal text-ink-4"> (you)</span></p>
                    <!-- Why Sopee took someone off a step ("Michael Osei is no longer in this workspace") is Sopee's, not a quote -->
                    <p v-if="a.action === 'skipped' && a.note" class="text-[12px]/4 text-pretty text-ink-4">{{ reason(a) }}</p>
                    <p v-else class="truncate text-[12px] text-ink-4">
                      <template v-if="a.action === 'approved'">{{ signature(a) }}{{ a.actedBy && a.actedBy.id !== a.person.id ? ', on their behalf' : '' }}</template>
                      <template v-else>{{ a.person.role }}</template>
                    </p>
                    <p v-if="a.note && a.action !== 'skipped' && !(a.actedBy && a.actedBy.id !== a.person.id && a.action === 'approved')" class="mt-1 rounded-md bg-surface-well px-2 py-1 text-[12px] text-ink-2">“{{ a.note }}”</p>
                  </div>
                  <UiPill :tone="actionTone[a.action]" class="self-start">{{ a.action === 'approved' && a.meaning === 'review' ? 'Reviewed' : actionLabel[a.action] }}</UiPill>
                </li>
              </ul>
            </li>
          </ol>
        </CollapsibleContent>
      </CollapsibleRoot>
    </div>

    <div class="sp-card-foot mt-auto">
      <div v-if="revision.status === 'published'" class="flex items-center gap-2 text-[13px] text-ok">
        <Check class="size-4" aria-hidden="true" /> Published as version <span class="font-mono text-[12px]">{{ publishedLabel ?? '' }}</span>. Every approver signed off.
      </div>
      <p v-else-if="revision.status === 'rejected'" class="text-[13px] text-ink-3">Rejected. The document was not changed.</p>
      <p v-else-if="revision.status === 'stale'" class="text-[13px]/5 text-warn">
        Out of date: the {{ whole ? 'document' : 'section' }} changed after this draft was written, or the document was archived, so it was not published. A new draft is needed.
      </p>
      <div v-else-if="revision.status === 'draft'" class="flex flex-wrap items-center justify-end gap-2">
        <p class="mr-auto text-[12.5px]/5 text-ink-3">Not sent for approval yet. Its author is still writing it.</p>
        <UiButton v-if="canEdit" variant="primary" @click="emit('edit')"><PencilLine aria-hidden="true" /> Continue editing</UiButton>
      </div>
      <div v-else class="flex flex-col gap-2">
        <p v-if="ownChange" class="text-right text-[12px]/4 text-ink-4">You proposed this change, so someone else has to approve it.</p>
        <p v-else-if="myTurn" class="text-right text-[12px]/4 text-ink-4">Signed as <strong class="font-medium text-ink-2">{{ myName }}</strong>, meaning {{ myMeaning === 'approval' ? 'you approve it for use' : 'you reviewed it' }}.</p>
        <p v-else-if="!myTurn && isAdmin && othersPending.length" class="text-right text-[12px]/4 text-ink-4">As an admin you can approve for {{ list(othersPending) }}. It’s recorded as on their behalf.</p>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <UiButton v-if="canRequestChanges" :disabled="busy" @click="emit('requestChanges')">Request changes</UiButton>
          <UiButton v-if="canEdit" :disabled="busy" @click="emit('edit')"><PencilLine aria-hidden="true" /> Edit draft</UiButton>
          <UiButton v-if="ownChange" variant="primary" disabled>Waiting for {{ list(waitingFor) }}</UiButton>
          <UiButton v-else-if="myTurn" variant="primary" :disabled="busy" @click="emit('approve', 'approve')"><Check aria-hidden="true" /> {{ remainingAfterMine.length ? 'Approve' : 'Approve & publish' }}</UiButton>
          <UiButton v-else-if="isAdmin" variant="primary" :disabled="busy" @click="emit('approve', 'approve_all')"><Check aria-hidden="true" /> Approve for everyone &amp; publish</UiButton>
          <UiButton v-else variant="primary" disabled>Waiting for {{ list(waitingFor) }}</UiButton>
        </div>
      </div>
    </div>
  </UiTray>
</template>
