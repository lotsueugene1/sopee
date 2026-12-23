<script setup lang="ts">
import { PhChatCircleText, PhClockCounterClockwise, PhEye, PhFileArrowUp, PhIdentificationBadge, PhPlugsConnected, PhShieldCheck, PhTrash, PhUserCheck, PhVideoCamera } from '@phosphor-icons/vue'
import { retentionLabel } from '#shared/meetings'
import { CircleAlert, Eye, Hash, PenLine, RefreshCw, Unplug } from 'lucide-vue-next'
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { isDocumentSource, isProvider, providerById, type IntegrationProvider } from '#shared/integrations'

definePageMeta({ crumbs: ({ params }) => [{ label: 'Integrations', to: '/integrations' }, { label: providerById(String(params.provider))?.name ?? 'Integration' }] })

const route = useRoute()
const id = String(route.params.provider)
if (!isProvider(id)) throw createError({ statusCode: 404, statusMessage: 'Unknown integration', fatal: true })
const provider = id as IntegrationProvider

const sopee = useSopee()
const { isAdmin, memberById } = sopee
const { byId, setupError, loadSetup, connect, disconnect, syncChannels } = useIntegrations()
const { notify } = useToast()
const { timeAgo, shortDate } = useFormat()
const row = computed(() => byId(provider)!)
useHead(() => ({ title: `${row.value.name} · Integrations · Sopee` }))
onMounted(() => loadSetup(true))

// Result of the OAuth round trip, then clean the URL
const FLASH: Record<string, string> = {
  denied: 'Connection cancelled. Nothing was connected.',
  expired: 'That connection attempt expired. Try again.',
  locked: 'Integrations stay as they are in this shared demo, so every visitor sees the same connected channels.',
  forbidden: 'Only owners and admins can connect integrations.',
  failed: 'The provider didn’t complete the connection. Try again; if it keeps failing, check the app’s client ID, secret and redirect URL.',
}
const flash = ref<{ tone: 'ok' | 'bad'; text: string } | null>(
  route.query.connected === '1' ? { tone: 'ok', text: `Connected to ${providerById(provider)!.name}.` }
    : typeof route.query.error === 'string' ? { tone: 'bad', text: FLASH[route.query.error] ?? FLASH.failed! } : null,
)
if (flash.value) navigateTo({ query: {} }, { replace: true })

const busy = ref(false)
async function start() {
  busy.value = true
  const err = await connect(provider)
  busy.value = false
  if (err) notify(err)
  else if (provider === 'notetaker') notify('Meeting notetaker switched on')
}
const confirmDisconnect = ref(false)
async function stop() {
  busy.value = true
  const err = await disconnect(provider)
  busy.value = false
  notify(err ?? `${row.value.name} disconnected`)
}

const hasChannels = provider === 'slack'
const syncing = ref(false)
async function sync() {
  syncing.value = true
  const r = await syncChannels('slack')
  syncing.value = false
  notify(r.error ?? (r.added ? `${r.added} new ${r.added === 1 ? 'channel' : 'channels'} found, switched off until you turn them on` : `Channel list is up to date (${r.count})`))
}
async function toggle(channelId: string, name: string, enabled: boolean) {
  const r = await sopee.setChannelEnabled(channelId, enabled)
  notify(r.error ?? (enabled ? `Sopee now reads #${name}` : `Sopee stopped reading #${name}`))
}
const channelFilter = ref('')
const channelShow = ref<'all' | 'on' | 'off'>('all')
const shownChannels = computed(() => row.value.channels
  .filter((c) => channelShow.value === 'all' || c.enabled === (channelShow.value === 'on'))
  .filter((c) => c.name.toLowerCase().includes(channelFilter.value.trim().toLowerCase()))
  .sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name)))

// What connecting looks like for a customer: sign in with their own account, approve, done
const STEPS: Record<IntegrationProvider, string[]> = {
  slack: ['Click Connect and sign in to Slack.', 'Choose your Slack workspace and approve Sopee’s access.', 'Back here, switch on the channels Sopee should read. Nothing is read until you do.'],
  google_docs: ['Click Connect and sign in with the Google account that can open your SOPs.', 'Approve Sopee reading your Google Docs. It can’t change or delete anything there.', 'In Library, choose Import, then Google Docs, and pick a Doc. It comes in as a draft you can correct before sending it for approval.'],
  notion: ['Click Connect and sign in to Notion.', 'Choose the pages Sopee may read: the ones that hold your SOPs. It can’t change anything there.', 'In Library, choose Import, then Notion, and pick a page. It comes in as a draft you can correct before sending it for approval.'],
  notetaker: ['Click Connect to switch on the notetaker for this workspace.', 'In Meetings, paste a Zoom, Google Meet or Teams link and confirm everyone in the meeting knows it will be recorded.', 'It joins as “Sopee Notetaker (recording)”, says so in the chat and on its video, and leaves without keeping anything if someone types “stop recording”. The transcript is saved with the meeting.'],
}
const connectSteps = computed(() => STEPS[provider])
const demo = useRuntimeConfig().public.demo
const importsDocuments = isDocumentSource(provider)
const disconnectText = hasChannels
  ? 'Sopee stops reading every channel, forgets the channel list and deletes the messages it kept from them. Decisions it already found stay.'
  : importsDocuments
    ? `Nobody can import from ${providerById(provider)!.name} until it’s connected again. Documents already imported stay in the library.`
    : 'Nobody can send the notetaker until it’s switched on again. Meetings and transcripts already saved stay, under the retention policy.'

const SAFEGUARDS = [
  { icon: PhUserCheck, title: 'The requester confirms consent', body: 'Whoever sends the notetaker confirms that everyone in the meeting knows it will be recorded. Sopee keeps who confirmed it and when.' },
  { icon: PhIdentificationBadge, title: 'It says it’s recording', body: 'It joins as “Sopee Notetaker (recording)”, its video shows a Recording notice, and it says so in the meeting chat as it joins.' },
  { icon: PhChatCircleText, title: 'Anyone can stop it', body: 'If anyone types “stop recording” in the chat, it leaves and the recording is discarded. Nothing from that meeting is kept.' },
  { icon: PhTrash, title: 'The recording service keeps nothing', body: 'Once Sopee has the transcript, the recording service’s copy of the audio, video and transcript is deleted.' },
]
</script>

<template>
  <div class="mx-auto flex w-full max-w-[1100px] min-w-0 flex-col gap-6 px-4 pt-7 pb-10 sm:px-8">
    <UiPageHeader>
      <template v-if="isAdmin" #actions>
        <UiButton v-if="row.connection" :disabled="busy" @click="confirmDisconnect = true"><Unplug aria-hidden="true" /> Disconnect</UiButton>
        <UiButton v-if="row.state === 'available'" variant="primary" :disabled="busy" @click="start">{{ busy ? 'Connecting…' : 'Connect' }}</UiButton>
        <UiButton v-if="row.state === 'attention' && row.setup?.available" variant="primary" :disabled="busy" @click="start"><RefreshCw aria-hidden="true" /> Reconnect</UiButton>
      </template>
    </UiPageHeader>
    <div class="flex items-start gap-4">
      <IntegrationsIcon :provider="row" :size="24" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="text-[20px]/7 font-medium tracking-[-0.015em] text-ink-1">{{ row.name }}</h1>
          <IntegrationsStatePill v-if="row.connection || row.setup" :state="row.state" />
        </div>
        <p class="mt-1 max-w-[640px] text-[13px]/5 tracking-[-0.005em] text-ink-3">{{ row.summary }}</p>
      </div>
    </div>

    <p v-if="flash" :role="flash.tone === 'bad' ? 'alert' : 'status'" class="rounded-[10px] px-3.5 py-2.5 text-[13px]" :class="flash.tone === 'ok' ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'">{{ flash.text }}</p>
    <p v-if="setupError" role="alert" class="rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">{{ setupError }}</p>
    <p v-if="row.connection?.status !== 'connected' && row.connection?.last_error" role="alert" class="flex items-center gap-2 rounded-[10px] bg-warn-soft px-3.5 py-2.5 text-[13px] text-ink-2">
      <CircleAlert class="size-4 shrink-0 text-warn" aria-hidden="true" /> {{ row.connection.last_error }}. Reconnect to resume.
    </p>

    <div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_300px]">
      <div class="flex min-w-0 flex-col gap-3">
        <!-- How connecting works, or that it isn't offered yet -->
        <UiTray v-if="!row.connection" :title="row.state === 'available' ? 'How connecting works' : `${row.name} isn’t set up here yet`" :meta="row.state === 'available' ? 'Takes about a minute. You can disconnect any time.' : 'Whoever runs this Sopee adds its app keys first. Then connecting takes about a minute.'">
          <ol class="flex flex-col gap-3 p-4 text-[13px]/5 text-ink-2">
            <li v-for="(step, n) in connectSteps" :key="n" class="flex gap-3">
              <span class="grid size-5 shrink-0 place-items-center rounded-full bg-surface-well text-[11px] font-semibold text-ink-3">{{ n + 1 }}</span>
              <p>{{ step }}</p>
            </li>
          </ol>
          <p v-if="demo && row.state === 'unavailable' && row.group === 'conversations'" class="sp-card-foot flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-ink-3" data-testid="demo-not-connected">
            This demo doesn’t connect to {{ row.name }}. Sopee reads a meeting transcript the same way: try one in Meetings.
            <UiButton size="sm" to="/meetings?add=sample">Add a meeting transcript</UiButton>
          </p>
          <p v-else-if="!isAdmin" class="sp-card-foot text-[12px] text-ink-4">Only owners and admins can connect integrations.</p>
        </UiTray>

        <!-- Channels -->
        <UiTray v-if="hasChannels && row.connection" title="Channels" :meta="`Sopee reads only the channels switched on here. ${row.channels.filter((c) => c.enabled).length} of ${row.channels.length} on.`">
            <template v-if="isAdmin" #actions>
              <UiButton size="sm" :disabled="syncing" @click="sync"><RefreshCw :class="syncing && 'animate-spin'" aria-hidden="true" /> {{ syncing ? 'Loading…' : 'Refresh list' }}</UiButton>
            </template>
          
          <div v-if="row.channels.length > 8" class="flex flex-wrap items-center gap-2 border-b-[0.5px] border-line px-4 py-2.5">
            <UiSearch v-model="channelFilter" placeholder="Find a channel" :width="240" class="max-sm:w-full!" />
            <UiFilterPills v-model="channelShow" label="Show" :options="[
              { value: 'all', label: 'All', count: row.channels.length },
              { value: 'on', label: 'On', count: row.channels.filter((c) => c.enabled).length },
              { value: 'off', label: 'Off', count: row.channels.filter((c) => !c.enabled).length },
            ]" />
          </div>
          <ul v-if="shownChannels.length" class="sp-scroll max-h-[420px]">
            <li v-for="c in shownChannels" :key="c.id" class="sp-card-row flex items-center gap-3">
              <Hash class="size-3.5 shrink-0 text-ink-4" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate text-[13px] text-ink-1">{{ c.name }}</span>
              <SwitchRoot :model-value="c.enabled" :disabled="!isAdmin" :aria-label="`Monitor ${c.name}`" class="relative h-5 w-9 shrink-0 rounded-full bg-surface-raised transition-colors disabled:opacity-50 data-[state=checked]:bg-accent" @update:model-value="(v: boolean) => toggle(c.id, c.name, v)">
                <SwitchThumb class="block size-4 translate-x-0.5 rounded-full bg-white shadow-chip transition-transform data-[state=checked]:translate-x-[18px]" />
              </SwitchRoot>
            </li>
          </ul>
          <UiEmpty v-else-if="!row.channels.length" title="No channels loaded yet" :body="isAdmin ? `Refresh the list to load channels from ${row.name}. They arrive switched off.` : 'An admin can load channels from here.'"><template #icon><Hash class="size-4" aria-hidden="true" /></template></UiEmpty>
          <p v-else class="p-4 text-[13px] text-ink-4">{{ channelFilter.trim() ? `No channels match “${channelFilter.trim()}”.` : `No channels are ${channelShow === 'on' ? 'on' : 'off'}.` }}</p>
        </UiTray>

        <!-- Google Docs, Notion: where importing happens -->
        <UiTray v-if="importsDocuments && row.connection?.status === 'connected'" :icon="PhFileArrowUp" title="Import a document" :meta="`Brings a ${provider === 'notion' ? 'page' : 'Doc'} into the library as a draft. Nothing in ${row.name} changes.`">
          <div class="flex flex-wrap items-center justify-between gap-3 p-4">
            <p class="max-w-[440px] text-[13px]/5 text-ink-3">Pick it, check how it came across and correct anything, then send it for approval like any new document.</p>
            <UiButton v-if="sopee.canEdit.value" variant="primary" :to="`/library/upload?from=${provider}`"><BrandLogo :name="row.logo!" :size="15" /> Import from {{ row.name }}</UiButton>
          </div>
        </UiTray>

        <!-- The notetaker: where to use it, and the safeguards that are always on -->
        <UiTray v-if="provider === 'notetaker' && row.connection" :icon="PhShieldCheck" title="Recording safeguards" meta="Always on. Nobody in the workspace can turn these off.">
          <template #actions><UiButton size="sm" to="/meetings"><PhVideoCamera aria-hidden="true" /> Open Meetings</UiButton></template>
          <ul class="flex flex-col">
            <li v-for="s in SAFEGUARDS" :key="s.title" class="sp-card-row flex gap-3">
              <component :is="s.icon" class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <div class="min-w-0">
                <p class="text-[13px]/5 font-medium text-ink-1">{{ s.title }}</p>
                <p class="text-[12.5px]/[18px] text-ink-3">{{ s.body }}</p>
              </div>
            </li>
            <li class="sp-card-row flex gap-3">
              <PhClockCounterClockwise class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <div class="min-w-0">
                <p class="text-[13px]/5 font-medium text-ink-1">Transcripts kept: {{ retentionLabel(sopee.org.value?.meetingRetentionDays).toLowerCase() }}</p>
                <p class="text-[12.5px]/[18px] text-ink-3">Set in <NuxtLink to="/settings" class="text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink-1">Settings</NuxtLink>. Expired lines disappear at once and are then deleted.<template v-if="sopee.org.value?.handlesPhi"> This workspace handles protected health information, so the notetaker only runs while a business associate agreement covers the recording service.</template></p>
              </div>
            </li>
          </ul>
        </UiTray>

      </div>

      <div class="flex flex-col gap-3">
        <UiTray v-if="row.connection" :icon="PhPlugsConnected" title="Connection">
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 px-4 py-3.5 text-[12.5px]/[18px]">
            <dt class="text-ink-4">Account</dt><dd class="truncate text-ink-1">{{ row.connection.account_label || '—' }}</dd>
            <dt class="text-ink-4">Connected</dt><dd class="text-ink-2">{{ shortDate(row.connection.connected_at) }}<template v-if="row.connection.connected_by && memberById(row.connection.connected_by)"> by {{ memberById(row.connection.connected_by)!.name }}</template></dd>
            <dt class="text-ink-4">Last sync</dt><dd class="text-ink-2">{{ row.connection.last_synced_at ? timeAgo(row.connection.last_synced_at) : 'Not yet' }}</dd>
          </dl>
        </UiTray>
        <UiTray :icon="PhEye" title="What Sopee can do">
          <div class="flex flex-col gap-4 px-4 py-3.5">
            <div>
              <p class="flex items-center gap-1.5 text-[12.5px]/[18px] font-medium text-ink-1"><Eye class="size-3.5 text-ink-4" aria-hidden="true" /> Reads</p>
              <ul class="mt-1.5 flex list-disc flex-col gap-1 pl-4 text-[12.5px]/[18px] text-ink-3"><li v-for="x in row.reads" :key="x">{{ x }}</li></ul>
            </div>
            <div>
              <p class="flex items-center gap-1.5 text-[12.5px]/[18px] font-medium text-ink-1"><PenLine class="size-3.5 text-ink-4" aria-hidden="true" /> Writes</p>
              <ul class="mt-1.5 flex list-disc flex-col gap-1 pl-4 text-[12.5px]/[18px] text-ink-3"><li v-for="x in row.writes" :key="x">{{ x }}</li></ul>
            </div>
          </div>
        </UiTray>
      </div>
    </div>

    <UiConfirmDialog
      v-model:open="confirmDisconnect" danger confirm-label="Disconnect"
      :title="`Disconnect ${row.name}?`"
      :description="disconnectText"
      @confirm="stop"
    />
  </div>
</template>
