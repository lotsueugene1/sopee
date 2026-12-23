<script setup lang="ts">
import { PhChatCenteredText, PhInfo, PhShieldCheck, PhTextAlignLeft, PhUsersThree } from '@phosphor-icons/vue'
import { Copy, Download, Link2, LogOut, MoreHorizontal, Pencil, Trash2 } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger, TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { PLATFORM_LABEL, clockOffset, durationLabel, isLive, meetingName, retentionLabel, speakerShares } from '#shared/meetings'

const route = useRoute()
const sopee = useSopee()
const { canEdit, isAdmin, org, members } = sopee
const { notify } = useToast()
const { shortDate, clockTime, timeAgo, dayLabel } = useFormat()

const meeting = computed(() => sopee.meetingById(String(route.params.id)))
if (!meeting.value) throw createError({ statusCode: 404, statusMessage: 'Meeting not found', fatal: true })
const name = computed(() => (meeting.value ? meetingName(meeting.value) : 'Meeting'))
definePageMeta({ crumbs: () => [{ label: 'Meetings', to: '/meetings' }, { label: 'Meeting' }] })
useHead(() => ({ title: `${name.value} · Meetings · Sopee` }))

const conversation = computed(() => sopee.conversationById(meeting.value?.conversationId))
const messages = computed(() => conversation.value?.messages ?? [])
const start = computed(() => Date.parse(meeting.value?.startedAt ?? messages.value[0]?.at ?? meeting.value?.requestedAt ?? '') || 0)
const offset = (iso: string) => clockOffset((Date.parse(iso) - start.value) / 1000)
const speakers = computed(() => speakerShares(messages.value.map((m) => ({ author: m.author.name, text: m.text }))))
const initialsOf = computed(() => new Map(messages.value.map((m) => [m.author.name, m.author.initials])))
const decisions = computed(() => sopee.decisions.value.filter((d) => d.conversationId && d.conversationId === meeting.value?.conversationId))
const revisionFor = (id: string) => sopee.revisions.value.find((r) => r.decisionId === id)

// Naming a voice: a recording only knows "Speaker 2", and no authority rule can clear what an unknown voice decides
const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
const isMember = (name: string) => members.value.some((p) => norm(p.name) === norm(name))
const canName = computed(() => canEdit.value && !org.value.locked && !!messages.value.length)
const memberOptions = computed(() => members.value.map((p) => ({ value: p.id, label: p.name, hint: p.role || p.team || undefined, initials: p.initials })))
const naming = ref<string | null>(null)
const namingOpen = computed({ get: () => !!naming.value, set: (v) => { if (!v) naming.value = null } })
const namedAs = ref<string[]>([])
const namingBusy = ref(false)
const namingError = ref<string | null>(null)
const turnsOf = (name: string) => messages.value.filter((m) => m.author.name === name).length
function startNaming(name: string) {
  naming.value = name
  namedAs.value = []
  namingError.value = null
}
async function saveSpeaker() {
  const speaker = naming.value
  const choice = namedAs.value[0]?.trim()
  if (!speaker || namingBusy.value) return
  if (!choice) {
    namingError.value = 'Choose a member, or type the name of someone who isn’t one.'
    return
  }
  const person = members.value.find((p) => p.id === choice)
  namingBusy.value = true
  namingError.value = null
  const r = await sopee.nameSpeaker(meeting.value!.id, speaker, person ? { userId: person.id } : { name: choice })
  namingBusy.value = false
  if (r.error) {
    namingError.value = r.error
    return
  }
  naming.value = null
  const refs = r.data?.rechecked.map((x) => x.ref) ?? []
  notify(`${speaker} is now ${person?.name ?? choice}${refs.length ? `. ${refs.join(', ')} checked again against the authority rules` : ''}`)
}

const lengthLabel = computed(() => {
  const m = meeting.value
  if (m?.startedAt && m.endedAt) return durationLabel(Date.parse(m.endedAt) - Date.parse(m.startedAt))
  if (messages.value.length > 1) return durationLabel(Date.parse(messages.value.at(-1)!.at) - Date.parse(messages.value[0]!.at))
  return null
})

// Transcript search, and showing only some speakers
const query = ref('')
const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? messages.value.filter((m) => `${m.author.name} ${m.text}`.toLowerCase().includes(q)) : messages.value
})
const transcriptFilters = useListFilters(searched, () => [
  { key: 'speaker', label: 'Speaker', values: (m) => [m.author.name], describe: (name) => ({ label: name, initials: initialsOf.value.get(name) }) },
])
const shown = computed(() => transcriptFilters.results)
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const highlight = (text: string) => {
  const q = query.value.trim()
  if (!q) return [{ text, hit: false }]
  return text.split(new RegExp(`(${escape(q)})`, 'ig')).filter(Boolean).map((part) => ({ text: part, hit: part.toLowerCase() === q.toLowerCase() }))
}

// What the transcript area says when there is no transcript to show
const waiting = computed<{ title: string; body: string } | null>(() => {
  const m = meeting.value
  if (!m || messages.value.length) return null
  if (conversation.value?.contentDeleted || m.transcriptDeletedAt) {
    const note = conversation.value?.contentDeleted?.note ?? 'Deleted'
    const at = conversation.value?.contentDeleted?.at ?? m.transcriptDeletedAt
    return { title: 'Transcript deleted', body: `${note}${at ? ` on ${shortDate(at)}` : ''}. Decisions and SOP changes made from this meeting are kept.` }
  }
  if (m.recording && m.status === 'processing') {
    return m.statusDetail === 'Uploading the recording'
      ? { title: 'Uploading the recording', body: 'Keep the page that’s uploading it open until it finishes.' }
      : { title: 'Transcribing the recording', body: 'Amazon Transcribe is turning it into text. Most recordings take a few minutes; the transcript appears here when it’s done.' }
  }
  if (m.recording && m.status === 'failed') return { title: 'The recording couldn’t be transcribed', body: m.statusDetail ?? 'Try adding it again.' }
  switch (m.status) {
    case 'requested':
    case 'joining': return { title: 'The notetaker is joining', body: m.statusDetail ?? 'It joins in a few seconds and says it’s recording as it does.' }
    case 'waiting_room': return { title: 'Waiting to be let in', body: 'The host needs to admit “Sopee Notetaker (recording)”. It gives up after 10 minutes.' }
    case 'recording': return { title: 'Recording now', body: 'The transcript appears here a few minutes after the meeting ends.' }
    case 'processing':
    case 'left': return { title: 'Preparing the transcript', body: 'This usually takes a few minutes after the call ends.' }
    case 'cancelled': return { title: 'Nothing was kept', body: m.statusDetail ?? 'The recording was discarded.' }
    case 'failed': return { title: 'The notetaker didn’t join', body: m.statusDetail ?? 'Try sending it again.' }
    default: return { title: 'No transcript', body: m.statusDetail ?? 'Nobody spoke while the notetaker was recording.' }
  }
})

// Privacy and retention
const lastLineAt = computed(() => messages.value.at(-1)?.at ?? null)
const keptUntil = computed(() => {
  if (meeting.value?.transcriptDeletedAt || conversation.value?.contentDeleted) return 'Deleted'
  if (!messages.value.length) return '—'
  const days = org.value.meetingRetentionDays
  if (days == null) return 'Until someone deletes it'
  return `Until ${shortDate(new Date(Date.parse(lastLineAt.value!) + days * 86_400_000).toISOString())}`
})
const providerCopy = computed(() => {
  const m = meeting.value!
  if (m.mediaDeletedAt) return `Deleted ${timeAgo(m.mediaDeletedAt)}`
  if (m.recording) return m.status === 'processing' ? 'Deleted once it’s transcribed' : 'Being deleted'
  if (m.status === 'failed' || m.status === 'requested') return 'Nothing recorded'
  if (isLive(m.status)) return 'Deleted after the meeting'
  return 'Being deleted'
})
const joined = computed(() => !!meeting.value && !['requested', 'failed'].includes(meeting.value.status))

// Keep up with the notetaker while it's busy
let timer: ReturnType<typeof setInterval> | undefined
const busy = computed(() => !!meeting.value && (isLive(meeting.value.status) || meeting.value.status === 'processing' || meeting.value.status === 'left'))
watch(busy, (on) => {
  clearInterval(timer)
  if (on) timer = setInterval(() => sopee.refresh(), 10_000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(timer))

// Actions
const removeOpen = ref(false)
const confirmDelete = ref(false)
async function deleteTranscript() {
  const r = await sopee.deleteMeetingTranscript(meeting.value!.id)
  notify(r.error ?? 'Transcript deleted')
}
const where = computed(() => {
  const m = meeting.value!
  if (!m.added) return `${PLATFORM_LABEL[m.platform]} call`
  const kind = m.recording ? 'recording' : 'transcript'
  return m.platform === 'other' ? `${kind[0]!.toUpperCase()}${kind.slice(1)}` : `${PLATFORM_LABEL[m.platform]} ${kind}`
})
// A meeting no decision came from can go altogether; one with decisions stays as where they came from
const canDeleteMeeting = computed(() => isAdmin.value && !!meeting.value && !busy.value && !decisions.value.length)
const confirmDeleteMeeting = ref(false)
async function removeMeeting() {
  const r = await sopee.deleteMeeting(meeting.value!.id)
  if (r.error) return notify(r.error)
  await navigateTo('/meetings')
  notify('Meeting deleted')
  void sopee.refresh()
}
const hasMenu = computed(() => !!meeting.value?.url || (isAdmin.value && messages.value.length > 0) || canDeleteMeeting.value)
async function copyLink() {
  if (!meeting.value?.url) return
  await navigator.clipboard.writeText(meeting.value.url)
  notify('Meeting link copied')
}
function download() {
  const m = meeting.value!
  const head = [name.value, `${PLATFORM_LABEL[m.platform]} · ${shortDate(m.startedAt ?? m.requestedAt)} ${clockTime(m.startedAt ?? m.requestedAt)}`, '']
  const body = messages.value.map((x) => `[${offset(x.at)}] ${x.author.name}: ${x.text}`)
  const blob = new Blob([[...head, ...body, ''].join('\n')], { type: 'text/plain;charset=utf-8' })
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${name.value.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'meeting'}-transcript.txt` })
  a.click()
  URL.revokeObjectURL(a.href)
}
const menuItem = 'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-ink-1'
const tab = ref('transcript')
const DT = 'text-ink-4'
const DD = 'min-w-0 text-ink-2'
</script>

<template>
  <div v-if="meeting" class="flex min-h-full flex-col px-4 pt-7 pb-6 sm:px-8">
    <UiPageHeader>
      <template #actions>
        <UiButton v-if="canEdit && isLive(meeting.status)" @click="removeOpen = true"><LogOut aria-hidden="true" /> <span class="max-sm:sr-only">Remove notetaker</span></UiButton>
        <UiButton v-if="messages.length" @click="download"><Download aria-hidden="true" /> <span class="max-sm:sr-only">Download transcript</span></UiButton>
        <DropdownMenuRoot v-if="hasMenu">
          <DropdownMenuTrigger class="sp-btn sp-btn-icon" aria-label="More actions"><MoreHorizontal aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="6" class="z-50 w-56 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem v-if="meeting.url" :class="menuItem" @select="copyLink"><Link2 class="size-4" aria-hidden="true" /> Copy meeting link</DropdownMenuItem>
              <template v-if="canDeleteMeeting || (isAdmin && messages.length)">
                <DropdownMenuSeparator v-if="meeting.url" class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem v-if="canDeleteMeeting" :class="[menuItem, '!text-bad']" @select="confirmDeleteMeeting = true"><Trash2 class="size-4" aria-hidden="true" /> Delete meeting</DropdownMenuItem>
                <DropdownMenuItem v-else :class="[menuItem, '!text-bad']" @select="confirmDelete = true"><Trash2 class="size-4" aria-hidden="true" /> Delete transcript</DropdownMenuItem>
              </template>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </template>
    </UiPageHeader>

    <header class="flex min-w-0 flex-col gap-1">
      <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <BrandSource :kind="meeting.platform === 'other' ? 'meeting' : meeting.platform" :size="18" />
        <h1 class="min-w-0 text-[20px]/7 font-medium tracking-[-0.015em] text-pretty text-ink-1">{{ name }}</h1>
        <MeetingsStatusPill :meeting="meeting" />
        <UiSamplePill :at="meeting.requestedAt" />
      </div>
      <p class="flex flex-wrap items-center gap-x-1.5 text-[13px]/5 tracking-[-0.005em] text-ink-3">
        <span>{{ dayLabel(meeting.startedAt ?? meeting.requestedAt) }} at {{ clockTime(meeting.startedAt ?? meeting.requestedAt) }}</span>
        <template v-if="lengthLabel"><span aria-hidden="true">·</span><span>{{ lengthLabel }}</span></template>
        <template v-if="speakers.length"><span aria-hidden="true">·</span><span>{{ speakers.length }} {{ speakers.length === 1 ? 'speaker' : 'speakers' }}</span></template>
        <span aria-hidden="true">·</span>
        <span>{{ meeting.added ? 'added' : 'sent' }} by {{ meeting.requestedBy?.name ?? 'a former member' }}</span>
      </p>
    </header>

    <div class="mt-6 grid min-h-0 flex-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <TabsRoot v-model="tab" class="flex min-w-0 flex-col">
        <UiTray :title="where" :meta="messages.length ? `${messages.length} ${messages.length === 1 ? 'turn' : 'turns'}` : undefined" class="min-h-[420px]">
          <template #icon><BrandSource :kind="meeting.platform === 'other' ? 'meeting' : meeting.platform" :size="15" /></template>
          <div class="flex flex-wrap items-center gap-x-2 border-b-[0.5px] border-line pr-3">
            <TabsList class="sp-tabs min-w-0 flex-1 border-b-0" aria-label="Meeting views">
              <TabsTrigger value="transcript" class="sp-tab"><PhTextAlignLeft :size="15" weight="fill" aria-hidden="true" /> Transcript</TabsTrigger>
              <TabsTrigger value="decisions" class="sp-tab"><PhChatCenteredText :size="15" weight="fill" aria-hidden="true" /> Decisions <span class="font-mono text-[11.5px] text-ink-4">{{ decisions.length }}</span></TabsTrigger>
            </TabsList>
            <UiSearch v-if="tab === 'transcript' && messages.length > 6" v-model="query" placeholder="Search the transcript" :width="220" class="my-2 max-sm:w-full!" />
            <UiFilters v-if="tab === 'transcript' && speakers.length > 1" :state="transcriptFilters" chips-class="pb-2 pl-4" />
          </div>

          <TabsContent value="transcript" class="flex flex-1 flex-col">
            <ol v-if="shown.length" class="flex flex-col py-2" aria-label="Transcript">
              <li v-for="m in shown" :key="m.id" class="flex gap-3 px-4 py-2.5">
                <UiAvatar :initials="m.author.initials" :size="28" />
                <div class="min-w-0 flex-1">
                  <p class="flex items-baseline gap-2">
                    <span class="text-[13px] font-medium text-ink-1">{{ m.author.name }}</span>
                    <time :datetime="m.at" class="font-mono text-[11.5px] text-ink-4 tabular-nums" :title="clockTime(m.at)">{{ offset(m.at) }}</time>
                  </p>
                  <p class="mt-0.5 text-[13.5px]/[21px] text-ink-2"><template v-for="(part, i) in highlight(m.text)" :key="i"><mark v-if="part.hit" class="rounded-[3px] bg-accent-soft px-0.5 text-ink-1">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></p>
                </div>
              </li>
            </ol>
            <UiEmpty v-else-if="messages.length" title="Nothing matches" :body="`No line mentions “${query}”.`" />
            <UiEmpty v-else-if="waiting" :title="waiting.title" :body="waiting.body">
              <template #icon><PhTextAlignLeft :size="20" weight="fill" /></template>
            </UiEmpty>
          </TabsContent>

          <TabsContent value="decisions" class="flex flex-1 flex-col">
            <ul v-if="decisions.length">
              <li v-for="d in decisions" :key="d.id" class="sp-card-row flex items-center gap-3">
                <div class="min-w-0 flex-1">
                  <NuxtLink :to="revisionFor(d.id) ? `/review/${revisionFor(d.id)!.ref}` : `/decisions/${d.ref}`" class="block truncate text-[13px] font-medium text-ink-1 hover:underline">{{ d.summary }}</NuxtLink>
                  <p class="truncate text-[12px] text-ink-4"><span class="font-mono text-[11px]">{{ d.ref }}</span> · “{{ d.quote }}”</p>
                </div>
                <UiStatusPill :status="d.status" />
              </li>
            </ul>
            <UiEmpty v-else title="No decisions from this meeting yet" body="Decisions Sopee finds in this transcript, and the SOP changes drafted from them, are listed here.">
              <template #icon><PhChatCenteredText :size="20" weight="fill" /></template>
            </UiEmpty>
          </TabsContent>
        </UiTray>
      </TabsRoot>

      <aside class="flex min-w-0 flex-col gap-3">
        <UiTray v-if="speakers.length" :icon="PhUsersThree" title="Speakers" meta="Share of words spoken">
          <ul class="flex flex-col gap-3 px-4 py-3.5">
            <li v-for="s in speakers" :key="s.name" class="group flex items-start gap-2.5" data-testid="speaker">
              <UiAvatar :initials="initialsOf.get(s.name) ?? '?'" :size="22" />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline justify-between gap-2 text-[12.5px]/[18px]">
                  <span class="truncate text-ink-1">{{ s.name }}</span>
                  <span class="font-mono text-[11.5px] text-ink-3 tabular-nums">{{ Math.round(s.share * 100) }}%</span>
                </div>
                <UiMeter :value="s.share" class="mt-1" />
                <p v-if="canName && !isMember(s.name)" class="mt-1.5 text-[12px]/[17px] text-ink-4">
                  Not matched to a member, so the authority rules can’t clear what they decide.
                  <button type="button" class="font-medium text-ink-2 underline decoration-line underline-offset-2 hover:text-ink-1" data-testid="name-speaker" @click="startNaming(s.name)">Who is this?</button>
                </p>
              </div>
              <UiButton
                v-if="canName && isMember(s.name)" size="sm" variant="ghost" icon class="-my-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                :aria-label="`Change who ${s.name} is`" @click="startNaming(s.name)"
              ><Pencil aria-hidden="true" /></UiButton>
            </li>
          </ul>
        </UiTray>

        <UiTray :icon="PhShieldCheck" title="Privacy">
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 px-4 py-3.5 text-[12.5px]/[18px]">
            <dt :class="DT">Consent</dt>
            <dd :class="DD">
              <template v-if="meeting.consentConfirmedAt">{{ meeting.requestedBy?.name ?? 'The sender' }} confirmed everyone knew, {{ shortDate(meeting.consentConfirmedAt) }} {{ clockTime(meeting.consentConfirmedAt) }}</template>
              <template v-else>Not recorded (sent before Sopee asked)</template>
            </dd>
            <template v-if="meeting.recording">
              <dt :class="DT">Recording</dt>
              <dd :class="DD">{{ providerCopy }}</dd>
            </template>
            <template v-if="!meeting.added">
              <dt :class="DT">Notice</dt>
              <dd :class="DD">{{ joined ? 'Its name, its video and a chat message said it was recording' : 'It never joined' }}</dd>
              <dt :class="DT">Recording service copy</dt>
              <dd :class="DD">{{ providerCopy }}</dd>
            </template>
            <dt :class="DT">Transcript kept</dt>
            <dd :class="DD">{{ keptUntil }}<span v-if="messages.length && org.meetingRetentionDays != null" class="text-ink-4"> · policy: {{ retentionLabel(org.meetingRetentionDays).toLowerCase() }}</span></dd>
          </dl>
        </UiTray>

        <UiTray :icon="PhInfo" title="Details">
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 px-4 py-3.5 text-[12.5px]/[18px]">
            <template v-if="meeting.added">
              <dt :class="DT">Recorded in</dt><dd :class="DD">{{ meeting.platform === 'other' ? 'In person or another app' : PLATFORM_LABEL[meeting.platform] }}</dd>
            </template>
            <template v-else>
              <dt :class="DT">Platform</dt><dd :class="DD">{{ PLATFORM_LABEL[meeting.platform] }}</dd>
            </template>
            <template v-if="meeting.url">
              <dt :class="DT">Link</dt>
              <dd :class="DD" class="flex items-center gap-1.5">
                <span class="truncate font-mono text-[11.5px]">{{ meeting.url.replace(/^https:\/\//, '').replace(/\?.*$/, '') }}</span>
                <button type="button" class="shrink-0 text-ink-4 hover:text-ink-1" aria-label="Copy meeting link" @click="copyLink"><Copy class="size-3.5" aria-hidden="true" /></button>
              </dd>
            </template>
            <template v-if="meeting.statusDetail"><dt :class="DT">Status</dt><dd :class="DD">{{ meeting.statusDetail }}</dd></template>
            <dt :class="DT">{{ meeting.added ? 'Added' : 'Sent' }}</dt><dd :class="DD">{{ shortDate(meeting.requestedAt) }} {{ clockTime(meeting.requestedAt) }}</dd>
            <template v-if="meeting.startedAt"><dt :class="DT">{{ meeting.added ? 'Began' : 'Recording began' }}</dt><dd :class="DD">{{ meeting.added ? `${shortDate(meeting.startedAt)} ` : '' }}{{ clockTime(meeting.startedAt) }}</dd></template>
            <template v-if="meeting.endedAt"><dt :class="DT">{{ meeting.added ? 'Last turn' : 'Ended' }}</dt><dd :class="DD">{{ shortDate(meeting.endedAt) }} {{ clockTime(meeting.endedAt) }}</dd></template>
          </dl>
        </UiTray>
      </aside>
    </div>

    <MeetingsRemoveDialog v-model:open="removeOpen" :meeting="meeting" />
    <UiConfirmDialog
      v-model:open="confirmDelete" danger confirm-label="Delete transcript"
      title="Delete this transcript?"
      description="Sopee deletes every line of it, and anything the recording service still holds. The meeting stays in the list as where its decisions came from, and those decisions and the SOP changes made from them stay too. This can’t be undone."
      @confirm="deleteTranscript"
    />
    <UiConfirmDialog
      v-model:open="namingOpen" :title="`Who is ${naming}?`" confirm-label="Save" :busy="namingBusy" busy-label="Saving" :error="namingError"
      :description="`Sopee credits ${naming ? turnsOf(naming) : 0} ${naming && turnsOf(naming) === 1 ? 'line' : 'lines'} in this transcript to them, and checks the decisions they made again against the decision authority rules.`"
      @confirm="saveSpeaker"
    >
      <template #fields>
        <UiPicker v-model="namedAs" :options="memberOptions" single custom variant="field" label="Who it is" placeholder="Find a member, or type a name" no-match-label="No member by that name" />
      </template>
    </UiConfirmDialog>
    <UiConfirmDialog
      v-model:open="confirmDeleteMeeting" danger confirm-label="Delete meeting"
      title="Delete this meeting?"
      description="Sopee deletes its transcript, anything the recording service still holds, and the meeting itself, so it leaves the meetings list. The audit log keeps a note that it was deleted. This can’t be undone."
      @confirm="removeMeeting"
    />
  </div>
</template>
