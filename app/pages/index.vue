<script setup lang="ts">
import type { Figure } from '~/components/ui/Figures.vue'
import { PhBooks, PhChatCenteredText, PhClock, PhHandPalm, PhHouse, PhPulse, PhSealCheck, PhGitPullRequest } from '@phosphor-icons/vue'
import { BookCheck, CalendarClock } from 'lucide-vue-next'
import { reviewState } from '#shared/library'
import { heldBecause, needsConfirmation } from '#shared/decisions'

const { timeAgo, hour, calendarDay, today } = useFormat()

definePageMeta({ crumbs: [{ label: 'Home' }] })
useHead({ title: 'Home · Sopee' })

const { decisions, reviewQueue, openDecisions, documents, auditEvents, decisionById, documentById, timeToApproval, revisions, me, org } = useSopee()
const { user } = useAuth()

const greeting = computed(() => {
  const h = hour()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
})
const firstName = computed(() => (user.value?.name ?? '').split(' ')[0] || 'there')

const tta = computed(() => {
  const known = timeToApproval.value.slice(-8).filter((h): h is number => h != null)
  return { latest: known.at(-1) ?? null, first: known.length > 1 ? known[0]! : null }
})
const published = computed(() => revisions.value.filter((r) => r.status === 'published').length)
// The Library's to-do: what you still have to read, then reviews that are overdue or coming up (yours first)
const inUse = computed(() => documents.value.filter((d) => d.status === 'published'))
const toRead = computed(() => documents.value.filter((d) => needsAcknowledgment(d, me.value?.id)))
const reviewsDue = computed(() => inUse.value
  .map((d) => ({ d, state: reviewState(d.nextReviewOn, today()) }))
  .filter((x) => x.state === 'overdue' || x.state === 'due_soon')
  .sort((a, b) => Number(b.d.owner?.id === me.value?.id) - Number(a.d.owner?.id === me.value?.id) || (a.d.nextReviewOn ?? '').localeCompare(b.d.nextReviewOn ?? '')))
const libraryMeta = computed(() => {
  const overdue = reviewsDue.value.filter((x) => x.state === 'overdue').length
  const parts = [toRead.value.length && `${toRead.value.length} to read`, overdue && `${overdue} overdue for review`, reviewsDue.value.length - overdue && `${reviewsDue.value.length - overdue} due within 30 days`].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Every document is read and reviewed on schedule'
})
const attention = computed(() =>
  [...reviewQueue.value]
    .sort((a, b) => (a.status === 'changes_requested' ? -1 : 0) - (b.status === 'changes_requested' ? -1 : 0) || +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, 5),
)

// Decisions Sopee holds until someone with the authority confirms them, newest first
const held = computed(() => decisions.value.filter(needsConfirmation).sort((a, b) => +new Date(b.detectedAt) - +new Date(a.detectedAt)))
const heldMeta = computed(() => `${held.value.length} ${held.value.length === 1 ? 'decision' : 'decisions'} waiting for someone who may confirm ${held.value.length === 1 ? 'it' : 'them'}`)

const changesAsked = computed(() => reviewQueue.value.filter((r) => r.status === 'changes_requested').length)
const ttaTrend = computed(() => {
  const { latest, first } = tta.value
  if (latest == null || first == null) return { note: 'From draft to publish', dot: '' }
  if (latest < first) return { note: `Down from ${first}h in the last 8 weeks`, dot: 'bg-ok' }
  if (latest > first) return { note: `Up from ${first}h in the last 8 weeks`, dot: 'bg-warn' }
  return { note: 'Steady over the last 8 weeks', dot: '' }
})

const tiles = computed<Figure[]>(() => [
  { label: 'Awaiting review', value: reviewQueue.value.length, suffix: reviewQueue.value.length === 1 ? 'change' : 'changes', note: changesAsked.value ? `${changesAsked.value} with changes requested` : 'None sent back for edits', dot: changesAsked.value ? 'bg-bad' : '', icon: PhGitPullRequest, to: '/review' },
  { label: 'Open decisions', value: openDecisions.value.length, suffix: '', note: 'Detected, not yet published', dot: '', icon: PhChatCenteredText, to: '/decisions' },
  { label: 'Time to approval', value: tta.value.latest == null ? '—' : tta.value.latest, suffix: tta.value.latest == null ? '' : 'hours, median', note: ttaTrend.value.note, dot: ttaTrend.value.dot, icon: PhClock, to: '/analytics' },
  { label: 'Changes published', value: published.value, suffix: '', note: `${inUse.value.length} ${inUse.value.length === 1 ? 'document' : 'documents'} in use`, dot: '', icon: PhSealCheck, to: '/library' },
])

const standing = computed(() => {
  const waiting = reviewQueue.value.length
  const open = openDecisions.value.length
  if (!waiting && !open) return 'Nothing is waiting. Sopee is listening for the next decision.'
  const parts = [
    waiting && `${waiting} ${waiting === 1 ? 'change is' : 'changes are'} waiting for approval`,
    open && `${open} ${open === 1 ? 'decision hasn’t' : 'decisions haven’t'} been published yet`,
  ].filter(Boolean)
  return `${parts.join(' and ')}.`.replace(/^./, (c) => c.toUpperCase())
})

const trayLink = 'rounded-[5px] px-1 text-[12.5px]/5 font-medium text-ink-3 outline-offset-2 transition-colors hover:text-ink-1'
const row = 'flex items-center gap-3 border-b-[0.5px] border-line-soft px-4 py-3 transition-colors last:border-b-0 hover:bg-surface-hover'
</script>

<template>
  <div class="flex min-w-0 flex-col gap-6 px-4 pt-7 pb-8 sm:px-8">
    <UiPageHeader :title="`${greeting}, ${firstName}`" :description="standing" />

    <div class="flex min-w-0 flex-col gap-3">
      <HomeTryIt v-if="org.demoCopy" />
      <UiTray v-if="held.length" :icon="PhHandPalm" title="Held: needs someone with authority" :meta="heldMeta" data-testid="held-decisions">
        <template #actions><NuxtLink to="/decisions?authority=needs" :class="trayLink">View all</NuxtLink></template>
        <NuxtLink v-for="d in held.slice(0, 5)" :key="d.id" :to="`/decisions/${d.ref}`" :class="[row, 'items-start']">
          <BrandSource :kind="d.source" :size="18" class="mt-0.5" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px]/5 font-medium text-ink-1">{{ d.summary }}</p>
            <p class="truncate text-[12px]/4 text-ink-4">
              <span class="font-mono">{{ d.ref }}</span> · {{ d.decidedBy ? (d.decidedBy.title ? `${d.decidedBy.name}, ${d.decidedBy.title}` : d.decidedBy.name) : 'Someone Sopee couldn’t identify' }} · {{ d.channel }} · {{ timeAgo(d.detectedAt) }}
            </p>
            <p class="mt-1 text-[12.5px]/5 text-ink-2">{{ d.authorityReason || heldBecause(d.authority) }}</p>
          </div>
          <span class="flex shrink-0 gap-1"><UiSamplePill :at="d.detectedAt" /><UiPill tone="warn" dot>{{ d.authority === 'unclear' ? 'Couldn’t tell who' : 'Not allowed' }}</UiPill></span>
        </NuxtLink>
      </UiTray>

      <UiTray :icon="PhHouse" title="Overview" meta="right now">
        <UiFigures :figures="tiles" />
      </UiTray>

      <div class="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-start">
        <UiTray :icon="PhGitPullRequest" title="Needs your attention" meta="Changes waiting on an approver" class="xl:flex-1">
          <template #actions><NuxtLink to="/review" :class="trayLink">View all</NuxtLink></template>
          <NuxtLink v-for="r in attention" :key="r.id" :to="`/review/${r.ref}`" :class="row">
            <BrandSource v-if="decisionById(r.decisionId)" :kind="decisionById(r.decisionId)!.source" :size="18" />
            <UiAvatar v-else :initials="r.proposedBy?.initials ?? '?'" :size="18" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px]/5 font-medium text-ink-1">{{ r.title }}</p>
              <p class="truncate text-[12px]/4 text-ink-4">{{ documentById(r.documentId)?.title }} · {{ decisionById(r.decisionId)?.channel ?? `proposed by ${r.proposedBy?.name ?? 'a former member'}` }} · {{ timeAgo(r.createdAt) }}</p>
            </div>
            <UiStatusPill :status="r.status" />
          </NuxtLink>
          <UiEmpty v-if="!attention.length" title="You’re all caught up" body="Sopee flags the next decision that changes an SOP here.">
            <template #icon><PhGitPullRequest :size="20" weight="fill" /></template>
          </UiEmpty>
        </UiTray>

        <UiTray :icon="PhPulse" title="Recent activity" class="xl:w-[430px] xl:shrink-0">
          <template #actions><NuxtLink to="/audit" :class="trayLink">Audit log</NuxtLink></template>
          <ol v-if="auditEvents.length" class="px-4 py-1.5">
            <li v-for="e in auditEvents.slice(0, 6)" :key="e.id" class="flex gap-3 py-2">
              <span v-if="e.actor === 'sopee'" class="grid size-5 shrink-0 place-items-center"><BrandMark :size="18" /></span>
              <UiAvatar v-else :initials="e.actor.initials" :size="20" />
              <p class="min-w-0 flex-1 text-[12.5px]/5 text-ink-3">
                <strong class="font-medium text-ink-1">{{ e.actor === 'sopee' ? 'Sopee' : e.actor.name }}</strong>
                {{ e.action }} <span class="text-ink-1">{{ e.subject }}</span>
                <span class="block text-[12px]/4 text-ink-5">{{ timeAgo(e.at) }}</span>
              </p>
            </li>
          </ol>
          <p v-else class="px-4 py-3 text-[13px] text-ink-4">Nothing has happened yet.</p>
        </UiTray>
      </div>

      <UiTray :icon="PhBooks" title="Library" :meta="libraryMeta">
        <template #actions><NuxtLink to="/library" :class="trayLink">Library</NuxtLink></template>
        <NuxtLink v-for="d in toRead.slice(0, 5)" :key="`read-${d.id}`" :to="`/library/${d.id}`" :class="row">
          <span class="w-[62px] shrink-0 font-mono text-[12px] text-ink-4">{{ d.number }}</span>
          <span class="min-w-0 flex-1 truncate text-[13px] text-ink-1">{{ d.title }}</span>
          <UiPill tone="accent" :icon="BookCheck">Read version {{ d.versionLabel }}</UiPill>
        </NuxtLink>
        <NuxtLink v-for="{ d, state } in reviewsDue.slice(0, 6)" :key="`rev-${d.id}`" :to="`/library/${d.id}`" :class="row">
          <span class="w-[62px] shrink-0 font-mono text-[12px] text-ink-4">{{ d.number }}</span>
          <span class="min-w-0 flex-1 truncate text-[13px] text-ink-1">{{ d.title }}</span>
          <span class="text-[12px] text-ink-4 max-sm:hidden">{{ d.owner?.id === me?.id ? 'You review it' : d.owner?.name }}</span>
          <UiPill :tone="state === 'overdue' ? 'bad' : 'warn'" :icon="CalendarClock">{{ state === 'overdue' ? 'Review overdue' : 'Review' }} {{ calendarDay(d.nextReviewOn!) }}</UiPill>
        </NuxtLink>
        <p v-if="!toRead.length && !reviewsDue.length" class="px-4 py-3 text-[13px] text-ink-4">{{ inUse.length }} {{ inUse.length === 1 ? 'document' : 'documents' }} in use, all reviewed on schedule.</p>
      </UiTray>
    </div>
  </div>
</template>
