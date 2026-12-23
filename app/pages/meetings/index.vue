<script setup lang="ts">
import { PhCircleHalf, PhClock, PhFileText, PhHourglassMedium, PhPlus, PhUser, PhVideoCamera } from '@phosphor-icons/vue'
import { LogOut } from 'lucide-vue-next'
import { PLATFORM_LABEL, durationLabel, isLive, meetingName } from '#shared/meetings'
import type { Meeting } from '#shared/types/sopee'

definePageMeta({ crumbs: [{ label: 'Meetings' }] })
useHead({ title: 'Meetings · Sopee' })

const sopee = useSopee()
// Whether this Sopee can transcribe recordings (its AWS side is set up)
const canRecord = ref(false)
onMounted(async () => (canRecord.value = await sopee.recordingsAvailable()))
const { meetings, canEdit, decisions } = sopee
const { dayLabel, clockTime } = useFormat()
const { offered, blocked, live, loadSetup } = useNotetaker()
onMounted(() => loadSetup())

const filter = useQueryValue('show', 'all', ['all', 'live', 'transcribed', 'other'])
const query = ref('')
const FILTERS: Record<string, (m: Meeting) => boolean> = {
  all: () => true,
  live: (m) => isLive(m.status),
  transcribed: (m) => !!m.conversationId && !m.transcriptDeletedAt,
  other: (m) => !isLive(m.status) && (!m.conversationId || !!m.transcriptDeletedAt),
}
const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return meetings.value
    .filter(FILTERS[filter.value] ?? FILTERS.all!)
    .filter((m) => !q || `${meetingName(m)} ${PLATFORM_LABEL[m.platform]} ${m.requestedBy?.name ?? ''} ${m.statusDetail ?? ''}`.toLowerCase().includes(q))
})

// Filters: which platform, how it went, who added it, and whether decisions came of it
const withDecisions = computed(() => new Set(decisions.value.map((d) => d.conversationId)))
const STATES = Object.keys(MEETING_STATE_LABEL) as MeetingState[]
const filters = useListFilters(searched, () => [
  { key: 'platform', label: 'Platform', keepEmpty: true, choices: (['zoom', 'google_meet', 'teams', 'other'] as const).map((v) => ({ value: v, label: v === 'other' ? 'Other' : PLATFORM_LABEL[v] })), values: (m) => [m.platform] },
  { key: 'state', label: 'Status', choices: STATES.map((v) => ({ value: v, label: MEETING_STATE_LABEL[v] })), values: (m) => [meetingState(m)] },
  personFacet<Meeting>('by', 'Added by', (m) => [m.requestedBy]),
  { key: 'found', label: 'Decisions', choices: [{ value: 'yes', label: 'Decisions found' }, { value: 'no', label: 'None found' }], test: (m, v) => (!!m.conversationId && withDecisions.value.has(m.conversationId)) === (v === 'yes') },
  dateFacet<Meeting>('when', 'Date', (m) => m.startedAt ?? m.requestedAt),
])
const rows = computed(() => filters.results)

// The link without its query string: Zoom puts the passcode there
const shortLink = (url: string) => {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname}`.replace(/\/$/, '')
  } catch {
    return url
  }
}
const duration = (m: Meeting) => (m.startedAt && m.endedAt ? durationLabel(Date.parse(m.endedAt) - Date.parse(m.startedAt)) : m.status === 'recording' ? 'In progress' : '—')

// While a notetaker is in a call, its status changes come in through the server: check every 10 s
let timer: ReturnType<typeof setInterval> | undefined
const watching = computed(() => meetings.value.some((m) => isLive(m.status) || m.status === 'processing' || m.status === 'left'))
watch(watching, (on) => {
  clearInterval(timer)
  if (on) timer = setInterval(() => sopee.refresh(), 10_000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(timer))

const sending = ref(false)
const adding = ref(false)
// The demo's "Try it yourself" links here with ?add=sample: the dialog opens with the sample transcript
const route = useRoute()
const withSample = ref(false)
onMounted(() => {
  if (route.query.add !== 'sample') return
  if (canEdit.value) {
    withSample.value = true
    adding.value = true
  }
  const { add: _, ...query } = route.query
  void navigateTo({ query }, { replace: true })
})
watch(adding, (v) => !v && (withSample.value = false))
const removing = ref<Meeting | null>(null)
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) })
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader title="Meetings" hidden>
      <template v-if="canEdit" #actions>
        <UiButton :variant="offered && !blocked ? undefined : 'primary'" @click="adding = true"><PhFileText weight="fill" aria-hidden="true" /> {{ canRecord ? 'Add recording or transcript' : 'Add transcript' }}</UiButton>
        <UiButton v-if="offered" :variant="blocked ? undefined : 'primary'" :disabled="!!blocked" @click="sending = true"><PhPlus weight="bold" aria-hidden="true" /> Send notetaker</UiButton>
      </template>
    </UiPageHeader>

    <div v-if="blocked && canEdit" role="status" class="mx-5 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] bg-warn-soft px-3.5 py-2.5 text-[13px]/5 text-ink-2">
      <span class="font-medium text-ink-1">{{ blocked.title }}.</span>
      <!-- Beside the title when there's room, on its own line when there isn't (a phone) -->
      <span class="min-w-0 flex-[1_1_18rem]">{{ blocked.body }}</span>
      <UiButton v-if="blocked.action" size="sm" :to="blocked.action.to">{{ blocked.action.label }}</UiButton>
    </div>

    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search meetings or people" :width="280" class="max-sm:w-full!" />
      <UiFilterPills v-model="filter" label="Show" :options="[
        { value: 'all', label: 'All', count: meetings.length },
        { value: 'live', label: 'In a call', count: live.length },
        { value: 'transcribed', label: 'Transcribed', count: meetings.filter(FILTERS.transcribed!).length },
        { value: 'other', label: 'No transcript', count: meetings.filter(FILTERS.other!).length },
      ]" />
      <UiFilters :state="filters" />
      <template #meta>{{ live.length ? `${live.length} ${live.length === 1 ? 'notetaker' : 'notetakers'} in a call now` : rows.length === meetings.length ? `${meetings.length} ${meetings.length === 1 ? 'meeting' : 'meetings'}` : `${rows.length} of ${meetings.length}` }}</template>
    </UiToolbar>

    <div v-if="rows.length" class="overflow-x-auto border-t-[0.5px] border-line">
      <table class="sp-table min-w-[960px]">
        <thead>
          <tr>
            <UiTh :icon="PhVideoCamera" class="w-full">Meeting</UiTh>
            <UiTh :icon="PhCircleHalf">Status</UiTh>
            <UiTh :icon="PhUser">Added by</UiTh>
            <UiTh :icon="PhClock">When</UiTh>
            <UiTh :icon="PhHourglassMedium" align="right">Length</UiTh>
            <th class="w-px"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in rows" :key="m.id" class="cursor-pointer" @click="navigateTo(`/meetings/${m.id}`)">
            <td class="max-w-0 min-w-[300px] py-2">
              <span class="flex min-w-0 items-center gap-2.5">
                <BrandSource :kind="m.platform === 'other' ? 'meeting' : m.platform" :size="16" />
                <span class="min-w-0">
                  <NuxtLink :to="`/meetings/${m.id}`" class="block truncate font-medium text-ink-1 hover:underline" @click.stop>{{ meetingName(m) }}</NuxtLink>
                  <span class="block truncate text-[12px]/4 text-ink-4">{{ m.statusDetail || (m.url ? shortLink(m.url) : m.recording ? 'Recording added' : 'Transcript added') }}</span>
                </span>
              </span>
            </td>
            <td><span class="flex gap-1"><MeetingsStatusPill :meeting="m" /><UiSamplePill :at="m.requestedAt" /></span></td>
            <td>
              <span v-if="m.requestedBy" class="flex items-center gap-2 whitespace-nowrap"><UiAvatar :initials="m.requestedBy.initials" :size="20" /> {{ m.requestedBy.name }}</span>
              <span v-else class="text-ink-4">—</span>
            </td>
            <td class="whitespace-nowrap text-ink-3">{{ dayLabel(m.startedAt ?? m.requestedAt) }}, {{ clockTime(m.startedAt ?? m.requestedAt) }}</td>
            <td class="text-right whitespace-nowrap text-ink-3 tabular-nums">{{ duration(m) }}</td>
            <td class="whitespace-nowrap text-right">
              <UiButton v-if="canEdit && isLive(m.status)" size="sm" @click.stop="removing = m"><LogOut aria-hidden="true" /> Remove</UiButton>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <UiEmpty v-else-if="meetings.length" class="border-t-[0.5px] border-line" title="No meetings match" body="Try another filter or search." >
      <template #icon><PhVideoCamera :size="20" weight="fill" /></template>
    </UiEmpty>
    <UiEmpty v-else class="border-t-[0.5px] border-line" title="No meetings yet" :body="canEdit ? `${canRecord ? 'Record a meeting or add a recording or transcript' : 'Add a transcript saved from your meeting app'}${offered ? ', or send the notetaker to a call' : ''}. Sopee finds the decisions in what was said.` : 'When someone adds a meeting recording or transcript, it shows up here.'">
      <template #icon><PhVideoCamera :size="20" weight="fill" /></template>
      <div v-if="canEdit" class="flex flex-wrap justify-center gap-2">
        <UiButton variant="primary" @click="adding = true"><PhFileText weight="fill" aria-hidden="true" /> {{ canRecord ? 'Add recording or transcript' : 'Add transcript' }}</UiButton>
        <UiButton v-if="offered && !blocked" @click="sending = true"><PhPlus weight="bold" aria-hidden="true" /> Send notetaker</UiButton>
      </div>
    </UiEmpty>

    <MeetingsSendDialog v-if="canEdit" v-model:open="sending" @sent="(id) => navigateTo(`/meetings/${id}`)" />
    <MeetingsTranscriptDialog v-if="canEdit" v-model:open="adding" :sample="withSample" @added="(id) => navigateTo(`/meetings/${id}`)" />
    <MeetingsRemoveDialog v-model:open="removeOpen" :meeting="removing" />
  </div>
</template>
