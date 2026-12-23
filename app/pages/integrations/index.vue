<script setup lang="ts">
import { PhBooks, PhChatsCircle } from '@phosphor-icons/vue'
import { CircleCheck, Upload } from 'lucide-vue-next'
import { GROUPS, type IntegrationProvider } from '#shared/integrations'

definePageMeta({ crumbs: [{ label: 'Integrations' }] })
useHead({ title: 'Integrations · Sopee' })

const sopee = useSopee()
const { isAdmin } = sopee
const { rows, setupError, loadSetup, connect } = useIntegrations()
const { notify } = useToast()
const { timeAgo } = useFormat()
const demo = useRuntimeConfig().public.demo
onMounted(() => loadSetup(true))

const connecting = ref<IntegrationProvider | null>(null)
async function start(id: IntegrationProvider) {
  connecting.value = id
  const err = await connect(id)
  connecting.value = null
  if (err) notify(err)
  else if (id === 'notetaker') notify('Meeting notetaker switched on')
}

// The notetaker is run by this Sopee itself: where it hasn't been set up, it isn't offered at all
const offered = computed(() => rows.value.filter((r) => r.auth !== 'built_in' || r.setup?.available))
const connectedCount = computed(() => offered.value.filter((r) => r.connection).length)
const monitored = computed(() => sopee.channels.value.filter((c) => c.enabled).length)

const GROUP_ICON = { conversations: PhChatsCircle, sops: PhBooks } as const
const TILE = 'flex flex-col rounded-[10px] border-[0.5px] border-line-soft bg-surface-app p-4 transition-colors hover:border-line-control'
const query = ref('')
const show = ref('all')
const matches = (text: string) => text.toLowerCase().includes(query.value.trim().toLowerCase())
// Uploading needs no connection, so its tile shows under All only
const showUpload = computed(() => show.value === 'all' && matches('Upload a file Word PDF Markdown text SOP'))
const groups = computed(() => GROUPS
  .map((g) => ({ ...g, items: offered.value.filter((r) => r.group === g.id && (show.value === 'all' || r.connection) && matches(`${r.name} ${r.summary}`)) }))
  .filter((g) => g.items.length || (g.id === 'sops' && showUpload.value)))
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPageHeader title="Integrations" hidden />

    <UiToolbar>
      <UiSearch v-model="query" placeholder="Search integrations" :width="260" class="max-sm:w-full!" />
      <UiFilterPills v-model="show" label="Show" :options="[{ value: 'all', label: 'All', count: offered.length + 1 }, { value: 'connected', label: 'Connected', count: connectedCount }]" />
      <template #meta>{{ connectedCount }} of {{ offered.length }} connected<template v-if="monitored"> · {{ monitored }} {{ monitored === 1 ? 'channel' : 'channels' }} monitored</template></template>
    </UiToolbar>

    <p v-if="setupError" role="alert" class="mx-5 mb-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">{{ setupError }}</p>

    <div class="flex min-w-0 flex-col gap-4 px-5 pt-1 pb-12">
      <UiTray v-for="g in groups" :key="g.id" :icon="GROUP_ICON[g.id]" :title="g.label" :meta="g.hint">
        <ul class="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
          <li v-for="r in g.items" :key="r.id" :class="TILE">
            <div class="flex items-start justify-between gap-3">
              <IntegrationsIcon :provider="r" />
              <IntegrationsStatePill v-if="r.connection || r.setup" :state="r.state" />
            </div>
            <NuxtLink :to="`/integrations/${r.id}`" class="mt-3 text-[13.5px]/5 font-medium text-ink-1 hover:underline">{{ r.name }}</NuxtLink>
            <p class="mt-1 flex-1 text-[12.5px]/[18px] text-ink-3">{{ r.summary }}</p>
            <p v-if="demo && r.state === 'unavailable' && r.group === 'conversations'" class="mt-3 text-[12px]/[17px] text-ink-4">
              Not connected in this demo. <NuxtLink to="/meetings?add=sample" class="text-ink-2 underline underline-offset-2 hover:text-ink-1">Add a meeting transcript</NuxtLink> to see the same flow.
            </p>
            <p v-if="r.connection" class="mt-3 truncate text-[12px] text-ink-4">
              {{ r.connection.account_label }}<template v-if="r.channels.length"> · {{ r.channels.filter((c) => c.enabled).length }} of {{ r.channels.length }} channels on</template><template v-else-if="r.connection.last_synced_at"> · synced {{ timeAgo(r.connection.last_synced_at) }}</template>
            </p>
            <div class="mt-4 flex items-center gap-2">
              <UiButton v-if="r.state === 'available' && isAdmin" size="sm" variant="primary" :disabled="connecting === r.id" @click="start(r.id)">{{ connecting === r.id ? 'Connecting…' : 'Connect' }}</UiButton>
              <UiButton size="sm" :variant="r.state === 'available' && isAdmin ? 'ghost' : 'default'" :to="`/integrations/${r.id}`">{{ r.connection ? 'Manage' : 'Details' }}</UiButton>
            </div>
          </li>

          <li v-if="g.id === 'sops' && showUpload" :class="TILE">
            <div class="flex items-start justify-between gap-3">
              <span class="grid size-10 place-items-center rounded-[10px] bg-surface-card shadow-chip ring-[0.5px] ring-line-card"><Upload class="size-5 text-ink-2" aria-hidden="true" /></span>
              <UiPill tone="ok" :icon="CircleCheck">Always on</UiPill>
            </div>
            <NuxtLink to="/library/upload" class="mt-3 text-[13.5px]/5 font-medium text-ink-1 hover:underline">Upload a file</NuxtLink>
            <p class="mt-1 flex-1 text-[12.5px]/[18px] text-ink-3">Upload a Word, PDF, Markdown or text file, or paste one in. It comes in as a draft to check before it’s published.</p>
            <div class="mt-4"><UiButton size="sm" to="/library/upload">Upload</UiButton></div>
          </li>
        </ul>
      </UiTray>

      <UiEmpty v-if="!groups.length" class="rounded-[14px] border-[0.5px] border-dashed border-line-strong" :title="show === 'connected' && !query.trim() ? 'Nothing connected yet' : 'No integrations match'" :body="show === 'connected' && !query.trim() ? 'Connect one from All and it shows up here.' : 'Try another name, or look in All.'" />
    </div>
  </div>
</template>
