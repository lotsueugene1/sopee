<script setup lang="ts">
import { PhCheckCircle, PhCircleDashed, PhCircleNotch, PhPlayCircle } from '@phosphor-icons/vue'
import { needsConfirmation } from '#shared/decisions'

/*
 * Home, in a visitor's private copy of the demo: the whole loop as four steps, each ticked off as
 * the visitor does it in their copy. Add a meeting transcript, see the decision Sopee holds because
 * the person who made it wasn't allowed to, confirm it, then approve the change it drafts and watch
 * the procedure change.
 */
const sopee = useSopee()
const { org, meetings, decisions, revisions, documentById, changeSetById } = sopee

const since = computed(() => org.value.sampleBefore ?? '')
const mine = <T,>(list: T[], at: (x: T) => string) => list.filter((x) => since.value && at(x) >= since.value)

const meeting = computed(() => mine(meetings.value, (m) => m.requestedAt).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0] ?? null)
// The decision from the visitor's meeting that is (or was) held: the one this loop is about
const decision = computed(() => {
  const found = mine(decisions.value, (d) => d.detectedAt).filter((d) => d.kind === 'decision')
  const fromMeeting = meeting.value?.conversationId ? found.filter((d) => d.conversationId === meeting.value!.conversationId) : found
  const list = fromMeeting.length ? fromMeeting : found
  return list.find((d) => needsConfirmation(d) || d.confirmedAt) ?? list[0] ?? null
})
const revision = computed(() => {
  const d = decision.value
  if (!d) return null
  const list = revisions.value.filter((r) => r.decisionId === d.id)
  return list.find((r) => r.status === 'published') ?? list[0] ?? null
})

const held = computed(() => !!decision.value && (needsConfirmation(decision.value) || !!decision.value.confirmedAt))
// Reading a meeting takes seconds. It may finish in a request this page isn't waiting on, so look
// again every few seconds while it reads; after a minute and a half, it found nothing.
const READ_MS = 90_000
const clock = ref(Date.now())
const waiting = computed(() => !!meeting.value?.conversationId && !decision.value)
const reading = computed(() => waiting.value && clock.value - Date.parse(meeting.value!.requestedAt) < READ_MS)
const foundNone = computed(() => waiting.value && !reading.value)
let poll: ReturnType<typeof setInterval> | undefined
watch(waiting, (on) => {
  clearInterval(poll)
  if (!on) return
  clock.value = Date.now()
  poll = setInterval(() => {
    clock.value = Date.now()
    if (reading.value) void sopee.refresh()
  }, 4_000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(poll))
const steps = computed(() => {
  const d = decision.value
  const r = revision.value
  const doc = r ? documentById(r.documentId) : undefined
  // A change across documents is approved as one change request (CR-…)
  const ref = (r && changeSetById(r.changeSetId)?.ref) ?? r?.ref
  return [
    {
      title: 'Add a meeting transcript',
      body: 'Use the sample (a returns huddle) or paste your own. Each line starts with who spoke.',
      done: !!meeting.value,
      action: meeting.value ? { label: 'Open the meeting', to: `/meetings/${meeting.value.id}` } : { label: 'Add the sample', to: '/meetings?add=sample' },
    },
    {
      title: 'See the decision held',
      body: reading.value
        ? 'Sopee is reading the meeting now. It takes a few seconds.'
        : foundNone.value
          ? 'Sopee found no settled decision in that meeting. Add the sample, or a transcript where someone settles a change.'
          : 'Sopee credits the decision to whoever made it and checks your decision authority rules. In the sample, Michael Osei, who runs fulfilment, decides something for the Support team, which the rules don’t let him do: so it waits for someone who may.',
      done: held.value,
      busy: reading.value,
      action: d ? { label: `Open ${d.ref}`, to: `/decisions/${d.ref}` } : foundNone.value ? { label: 'Add the sample', to: '/meetings?add=sample' } : null,
    },
    {
      title: 'Confirm it',
      body: 'You’re the workspace owner, so you may. Then press Find affected SOPs: Sopee finds the procedure the decision changes and drafts the new wording.',
      done: !!d?.confirmedAt,
      action: d && held.value && !d.confirmedAt ? { label: `Confirm ${d.ref}`, to: `/decisions/${d.ref}` } : null,
    },
    {
      title: 'Send it for approval and watch the procedure change',
      body: 'Create the change request. It follows your approval rules, whose approvers here are sample people, so use Admin override (in the ⋯ menu) with a reason. In your copy you may approve your own change. The new version is published.',
      done: r?.status === 'published',
      action: r
        ? (r.status === 'published' && doc ? { label: `Open ${doc.title}`, to: `/library/${doc.id}` } : { label: `Open ${ref}`, to: `/review/${ref}` })
        : d?.confirmedAt ? { label: `Find affected SOPs`, to: `/decisions/${d.ref}` } : null,
    },
  ]
})
const current = computed(() => steps.value.findIndex((s) => !s.done))
const meta = computed(() => (current.value === -1 ? 'Done: the procedure changed' : `Step ${current.value + 1} of 4`))
</script>

<template>
  <UiTray :icon="PhPlayCircle" title="Try it yourself" :meta="meta" data-testid="try-it">
    <ol class="divide-y-[0.5px] divide-line-soft">
      <li v-for="(s, i) in steps" :key="s.title" class="flex items-start gap-3 px-4 py-3" :class="i > current && current !== -1 && 'opacity-60'">
        <PhCheckCircle v-if="s.done" :size="18" weight="fill" class="mt-px shrink-0 text-ok" aria-label="Done" />
        <PhCircleNotch v-else-if="s.busy" :size="18" weight="bold" class="mt-px shrink-0 animate-spin text-ink-4" aria-label="In progress" />
        <PhCircleDashed v-else :size="18" weight="bold" class="mt-px shrink-0 text-ink-4" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="text-[13px]/5 font-medium text-ink-1"><span class="text-ink-4 tabular-nums">{{ i + 1 }}.</span> {{ s.title }}</p>
          <p class="mt-0.5 text-[12.5px]/5 text-pretty text-ink-3">{{ s.body }}</p>
        </div>
        <UiButton v-if="s.action" size="sm" :variant="i === current ? 'primary' : undefined" :to="s.action.to" class="shrink-0">{{ s.action.label }}</UiButton>
      </li>
    </ol>
  </UiTray>
</template>
