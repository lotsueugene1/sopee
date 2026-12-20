<script setup lang="ts">
import { reviewState } from '#shared/library'
import { isLive } from '#shared/meetings'
import { PhMagnifyingGlass, PhSidebarSimple, PhX } from '@phosphor-icons/vue'
import { PRIMARY_NAV, SECONDARY_NAV } from '~/config/nav'
import type { NavEntry } from '~/config/nav'

const { collapsed = false, collapsible = false, closable = false } = defineProps<{
  collapsed?: boolean
  collapsible?: boolean
  closable?: boolean
}>()
const emit = defineEmits<{ toggle: []; close: [] }>()

const route = useRoute()
const palette = useCommandPalette()
const { orgId, openDecisions, reviewQueue, meetings, documents, me } = useSopee()
const { today } = useFormat()
const training = useTraining()
watch(() => orgId.value, () => training.loadMine(), { immediate: true })
// Meetings counts the notetakers in a call right now; Library, documents waiting on you; Training, yours to finish
const counts = computed(() => ({
  decisions: openDecisions.value.length,
  review: reviewQueue.value.length,
  meetings: meetings.value.filter((m) => isLive(m.status)).length,
  library: documents.value.filter((d) => needsAcknowledgment(d, me.value?.id) || (d.status === 'published' && d.owner?.id === me.value?.id && reviewState(d.nextReviewOn, today()) === 'overdue')).length,
  training: training.open.value,
}))

const isMac = ref(true)
onMounted(() => (isMac.value = /Mac|iPhone|iPad/.test(navigator.platform)))

const within = (to: string) => (to === '/' ? route.path === '/' : route.path === to || route.path.startsWith(`${to}/`))
const tabOf = () => String(route.query.tab ?? 'organization')

// A group opens on its own pages; the chevron opens or closes it anywhere else
const opened = ref(new Set<string>())
watch(() => route.path, () => {
  for (const e of SECONDARY_NAV) if (e.children && within(e.to)) opened.value.add(e.to)
}, { immediate: true })
const groupState = (e: NavEntry) => (e.children?.length ? (opened.value.has(e.to) ? 'open' : 'closed') : null)
function toggle(e: NavEntry) {
  const next = new Set(opened.value)
  if (next.has(e.to)) next.delete(e.to)
  else next.add(e.to)
  opened.value = next
}
// The parent is highlighted only when its sub-items aren't showing the current page
const isCurrent = (e: NavEntry) => within(e.to) && (!e.children || collapsed || groupState(e) === 'closed')

const iconButton = 'flex shrink-0 cursor-pointer items-center justify-center text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-2'
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden bg-surface-rail text-ink-1">
    <div
      class="flex h-14 shrink-0 items-center border-b-[0.5px] border-line"
      :class="collapsed ? 'justify-center' : 'gap-3 pr-3 pl-[23px]'"
    >
      <template v-if="!collapsed">
        <NuxtLink to="/" class="flex min-w-0 items-center gap-3 rounded-[5px] outline-offset-2" aria-label="Sopee home">
          <BrandWordmark :size="21" class="text-ink-1" />
        </NuxtLink>
        <span class="flex-1" />
        <button v-if="collapsible" type="button" class="size-7 rounded-[6px]" :class="iconButton" aria-label="Collapse sidebar" aria-expanded="true" @click="emit('toggle')">
          <PhSidebarSimple :size="17" aria-hidden="true" />
        </button>
        <button v-if="closable" type="button" class="size-7 rounded-[6px]" :class="iconButton" aria-label="Close navigation" @click="emit('close')">
          <PhX :size="16" aria-hidden="true" />
        </button>
      </template>
      <button
        v-else
        type="button"
        class="group flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-ink-1 transition-colors hover:bg-surface-hover"
        aria-label="Expand sidebar"
        aria-expanded="false"
        @click="emit('toggle')"
      >
        <BrandWordmark short :size="22" class="group-hover:hidden group-focus-visible:hidden" />
        <PhSidebarSimple :size="17" class="hidden text-ink-3 group-hover:block group-focus-visible:block" aria-hidden="true" />
      </button>
    </div>

    <nav class="sp-scroll flex min-h-0 grow flex-col overflow-x-hidden" aria-label="Main">
      <div class="flex flex-col gap-1 px-3 pt-2.5 pb-3.5" :class="collapsed && 'items-center'">
        <div v-if="!collapsed" class="w-full pb-1.5">
          <button
            type="button"
            class="flex h-8 w-full cursor-pointer items-center gap-2 rounded-[7px] border-[0.5px] border-line-soft bg-surface-well px-[9px] text-left shadow-well transition-colors hover:border-line-field"
            aria-label="Search SOPs, decisions and changes"
            aria-haspopup="dialog"
            @click="palette.show()"
          >
            <PhMagnifyingGlass :size="14" weight="bold" class="shrink-0 text-ink-4" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-[12.5px]/4 tracking-[-0.005em] text-ink-5">Search</span>
            <kbd class="flex h-[18px] shrink-0 items-center rounded-[4px] border-[0.5px] border-line-control bg-surface-chip px-[5px] font-mono text-[11px]/3.5 text-ink-3 pointer-coarse:hidden" aria-hidden="true">{{ isMac ? '⌘K' : 'Ctrl K' }}</kbd>
          </button>
        </div>
        <button v-else type="button" class="size-8 rounded-[8px]" :class="iconButton" aria-label="Search" aria-haspopup="dialog" @click="palette.show()">
          <PhMagnifyingGlass :size="17" weight="bold" aria-hidden="true" />
        </button>

        <ShellNavItem
          v-for="entry in PRIMARY_NAV"
          :key="entry.to"
          :entry="entry"
          :current="isCurrent(entry)"
          :collapsed="collapsed"
          :count="entry.count ? counts[entry.count] : undefined"
        />
      </div>

      <div class="h-[0.5px] shrink-0 bg-line" aria-hidden="true" />

      <div class="flex flex-col gap-1 px-3 pt-2.5" :class="collapsed && 'items-center pb-3'">
        <div v-if="!collapsed" class="flex h-7 shrink-0 items-end pb-1.5 pl-2.5">
          <span class="text-[11px]/3.5 font-medium tracking-[0.08em] whitespace-nowrap text-ink-4 uppercase">Workspace</span>
        </div>
        <template v-for="entry in SECONDARY_NAV" :key="entry.to">
          <ShellNavItem
            :entry="entry"
            :current="isCurrent(entry)"
            :collapsed="collapsed"
            :group="groupState(entry)"
            @toggle="toggle(entry)"
          />
          <div v-if="!collapsed && entry.children && groupState(entry) === 'open'" class="flex w-full flex-col">
            <ShellNavSubItem
              v-for="(child, i) in entry.children"
              :key="child.to"
              :label="child.label"
              :to="child.to"
              :current="route.path === entry.to && tabOf() === child.tab"
              :last="i === entry.children.length - 1"
            />
          </div>
        </template>
      </div>

      <div class="min-h-4 grow" />
    </nav>

    <div class="shrink-0 border-t-[0.5px] border-line" :class="collapsed && 'flex justify-center py-2'">
      <ShellAccountMenu :display="collapsed ? 'avatar' : 'sidebar'" />
    </div>
  </div>
</template>
