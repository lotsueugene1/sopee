<script setup lang="ts">
import { PhChatsCircle, PhX } from '@phosphor-icons/vue'
import { ArrowRight, BookText, CornerDownLeft, FileDiff, MessageSquareText, MessagesSquare, Search } from 'lucide-vue-next'
import { DialogContent, DialogPortal, DialogRoot, DialogTitle, VisuallyHidden } from 'reka-ui'
import { STARTERS, answerSources, type AssistantTurn } from '~/utils/assistant'
import { PRIMARY_NAV, SECONDARY_NAV, SETTINGS_TABS } from '~/config/nav'

/*
 * Search: a panel from the sidebar's edge to the right, leaving the sidebar usable, or across a
 * phone's screen. It finds SOPs, decisions and updates by name, what was said in the Slack channels
 * and meetings Sopee keeps, and where to go; anything typed can be asked of Sopee Agent, which
 * answers above the results and carries on in Sopee Agent.
 */

const { open } = useCommandPalette()
const collapsed = useSidebarCollapsed()
const { revisions, decisions, documents } = useSopee()
const { current, busy, ask, startNew } = useAssistant()
const route = useRoute()
const query = ref('')
const active = ref(0)
const filter = ref('all')
// Kept Slack messages and meeting lines, found by the database for what's typed
const { found: messages } = useMessageSearch(() => (open.value && query.value.trim() ? query.value.trim() : null), 20)
const PLACE: Record<string, string> = { slack: 'Slack', teams: 'Teams' }

// Beside the wide sidebar the panel leaves it usable, so it isn't modal there
const wide = useWideScreen()

/** `find`: what it's found by, when more than its label and hint. `matched`: the database matched it by its words already */
interface Item { id: string; group: string; label: string; hint?: string; find?: string; matched?: true; source?: string; to: string; icon: unknown }

const all = computed<Item[]>(() => [
  ...revisions.value.map((r) => ({ id: r.id, group: 'Updates', label: r.title, hint: r.ref, to: `/review/${r.ref}`, icon: FileDiff })),
  ...decisions.value.map((d) => ({ id: d.id, group: 'Decisions', label: d.summary, hint: d.ref, to: `/decisions/${d.ref}`, icon: MessageSquareText })),
  ...documents.value.filter((d) => !d.archived).map((d) => ({ id: d.id, group: 'SOPs', label: d.title, hint: d.versionLabel ?? '', find: `${d.title} ${d.number} ${d.versionLabel ?? ''}`, to: `/library/${d.id}`, icon: BookText })),
  ...messages.value.map((m): Item => ({
    id: m.message_id, group: PLACE[m.source] ?? 'Meetings', label: `${m.author_name}: ${m.body}`, hint: PLACE[m.source] ? m.channel : m.title || m.channel, matched: true, source: m.source,
    to: m.meeting_id ? `/meetings/${m.meeting_id}` : m.external_url ?? `/decisions?focus=${encodeURIComponent(m.channel)}`, icon: MessagesSquare,
  })),
  ...[...PRIMARY_NAV, ...SECONDARY_NAV].map((n) => ({ id: n.to, group: 'Go to', label: n.label, to: n.to, icon: ArrowRight })),
  ...SETTINGS_TABS.map((t) => ({ id: t.to, group: 'Go to', label: t.label, hint: 'Settings', to: t.to, icon: ArrowRight })),
  { id: '/account', group: 'Go to', label: 'Your account', hint: 'Name, password, appearance', to: '/account', icon: ArrowRight },
])

const starting = computed(() => !query.value.trim())
const matching = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) {
    // Before anything is typed: questions to try, then SOPs and where to go
    const starters = STARTERS.map((s): Item => ({ id: `ask:${s}`, group: 'Try asking', label: s, to: `/agent?q=${encodeURIComponent(s)}`, icon: PhChatsCircle }))
    return [...starters, ...all.value.filter((i) => i.group === 'SOPs' || i.group === 'Go to')]
  }
  return all.value.filter((i) => i.matched || (i.find ?? `${i.label} ${i.hint ?? ''}`).toLowerCase().includes(q))
})

const FILTERS = ['SOPs', 'Decisions', 'Updates']
const filters = computed(() => [
  { value: 'all', label: 'All' },
  ...[...FILTERS, ...['Slack', 'Teams', 'Meetings'].filter((g) => matching.value.some((i) => i.group === g))].map((g) => ({ value: g, label: g, count: matching.value.filter((i) => i.group === g).length })),
])

const results = computed(() => {
  const found = (filter.value === 'all' || starting.value ? matching.value : matching.value.filter((i) => i.group === filter.value)).slice(0, 40)
  // Anything typed can go to Sopee Agent: first when nothing else matches, otherwise last
  const typed = query.value.trim()
  if (typed.length < 3 || filter.value !== 'all') return found
  const askItem: Item = { id: 'ask', group: 'Sopee Agent', label: `Ask “${typed}”`, to: `/agent?q=${encodeURIComponent(typed)}`, icon: MessagesSquare }
  return found.length ? [...found, askItem] : [askItem]
})

const groups = computed(() => {
  const map = new Map<string, { item: Item; index: number }[]>()
  results.value.forEach((item, index) => {
    if (!map.has(item.group)) map.set(item.group, [])
    map.get(item.group)!.push({ item, index })
  })
  return [...map.entries()]
})

// Read out once typing pauses, not at every key
const announced = ref('')
let announceTimer: ReturnType<typeof setTimeout> | undefined
watch([query, () => results.value.length], () => {
  clearTimeout(announceTimer)
  const q = query.value.trim()
  const n = results.value.filter((i) => i.id !== 'ask').length
  announceTimer = setTimeout(() => (announced.value = !q ? '' : n ? `${n} result${n === 1 ? '' : 's'}` : 'No results'), 1400)
})
onBeforeUnmount(() => clearTimeout(announceTimer))

// ── asking from search ───────────────────────────────────────────────────────────────────────
const askedIn = ref<string | null>(null)
const asked = computed(() => (askedIn.value && current.value?.id === askedIn.value ? current.value : null))
const answer = computed(() => {
  const t = asked.value?.turns.at(-1)
  return t?.role === 'assistant' ? (t as AssistantTurn) : null
})
const question = computed(() => {
  const t = asked.value?.turns.at(-2)
  return t?.role === 'user' ? t.text : ''
})

function askHere(text: string) {
  // Another answer still being written: Sopee Agent shows it, and takes the question after
  if (busy.value) {
    open.value = false
    return navigateTo(`/agent?q=${encodeURIComponent(text)}`)
  }
  askedIn.value = startNew().id
  announced.value = 'Searching Sopee'
  void ask(text)
}
function followUp(text: string) {
  if (!asked.value || busy.value) return
  announced.value = 'Searching Sopee'
  void ask(text)
}
watch(() => answer.value?.status, (now, before) => {
  if (!answer.value || before !== 'streaming' || now === 'streaming') return
  const n = answerSources(answer.value.parts).length
  announced.value = now === 'error' ? answer.value.error ?? 'Sopee Agent couldn’t answer' : `Answer ready${n ? `, ${n} ${n === 1 ? 'source' : 'sources'}` : ''}`
})

watch([query, filter], () => (active.value = 0))
watch(open, (v) => {
  if (v) { query.value = ''; filter.value = 'all'; active.value = 0; announced.value = ''; askedIn.value = null }
})
watch(() => route.fullPath, () => (open.value = false))

function go(item?: Item) {
  if (!item) return
  if (item.id === 'ask') return askHere(query.value.trim())
  if (item.id.startsWith('ask:')) return askHere(item.label)
  open.value = false
  if (/^https:/.test(item.to)) navigateTo(item.to, { external: true, open: { target: '_blank' } })
  else navigateTo(item.to)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); active.value = Math.min(active.value + 1, results.value.length - 1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = Math.max(active.value - 1, 0) }
  else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); go(results.value[active.value]) }
}
watch(active, (i) => nextTick(() => document.getElementById(`palette-option-${i}`)?.scrollIntoView({ block: 'nearest' })))

// The sidebar stays usable beside the panel: its links change the page, which closes it
function keepForSidebar(e: Event) {
  if ((e.target as HTMLElement | null)?.closest('[data-sidebar]')) e.preventDefault()
}

onMounted(() => {
  const handler = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open.value = !open.value }
  }
  window.addEventListener('keydown', handler)
  onBeforeUnmount(() => window.removeEventListener('keydown', handler))
})
</script>

<template>
  <DialogRoot v-model:open="open" :modal="!wide">
    <DialogPortal>
      <Transition
        enter-active-class="transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-opacity motion-reduce:duration-150"
        enter-from-class="translate-x-full motion-reduce:translate-x-0 motion-reduce:opacity-0"
        leave-active-class="transition-transform duration-150 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-opacity"
        leave-to-class="translate-x-full motion-reduce:translate-x-0 motion-reduce:opacity-0"
      >
        <DialogContent
          class="fixed inset-y-0 right-0 left-0 z-50 flex flex-col border-line bg-surface-app shadow-pop outline-none lg:border-l-[0.5px]"
          :class="collapsed ? 'lg:left-14' : 'lg:left-[224px]'"
          :aria-describedby="undefined"
          @keydown="onKey"
          @interact-outside="keepForSidebar"
        >
          <VisuallyHidden><DialogTitle>Search Sopee</DialogTitle></VisuallyHidden>
          <div class="flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] border-line px-4 sm:px-6">
            <Search class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
            <input
              v-model="query"
              autofocus
              class="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink-1 outline-none placeholder:text-ink-5"
              placeholder="Search SOPs, decisions, updates and conversations, or ask a question…"
              aria-label="Search"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-results"
              :aria-activedescendant="results.length ? `palette-option-${active}` : undefined"
            >
            <kbd class="rounded border-[0.5px] border-line-control px-1.5 text-[11px] text-ink-4 max-sm:hidden">esc</kbd>
            <UiButton icon size="sm" variant="ghost" aria-label="Close search" title="Close" @click="open = false"><PhX aria-hidden="true" /></UiButton>
          </div>
          <div class="sp-scroll min-h-0 flex-1">
            <div class="mx-auto w-full max-w-[760px] px-2.5 py-3 sm:px-4">
              <UiFilterPills v-if="query.trim()" v-model="filter" :options="filters" label="Show" class="mx-1.5 mb-2 w-fit" />
              <p role="status" aria-live="polite" class="sr-only">{{ announced }}</p>
              <UiTray v-if="answer" :title="question" wrap :icon="PhChatsCircle" class="mx-1.5 mb-3" panel-class="px-4 py-3.5" :aria-busy="answer.status === 'streaming' || undefined">
                <template #actions>
                  <UiButton size="sm" variant="ghost" :to="`/agent/${askedIn}`">Open in Sopee Agent</UiButton>
                </template>
                <LazyAssistantAnswer :turn="answer" last @ask="followUp" />
              </UiTray>
              <div id="palette-results" role="listbox" aria-label="Results">
                <p v-if="!results.length" class="px-3 py-8 text-center text-[13px] text-ink-4">No results for “{{ query }}”</p>
                <p v-else-if="results.length === 1 && results[0]!.id === 'ask'" class="px-2.5 pt-2 pb-1 text-[12px] text-ink-4">Nothing by that name. Sopee Agent can search inside your documents and conversations.</p>
                <div v-for="[group, entries] in groups" :key="group" role="group" :aria-label="group" class="mb-1">
                  <p class="sp-label px-2.5 pt-2 pb-1" aria-hidden="true">{{ group }}</p>
                  <button
                    v-for="{ item, index } in entries"
                    :id="`palette-option-${index}`"
                    :key="item.group + item.id"
                    type="button"
                    role="option"
                    tabindex="-1"
                    :aria-selected="index === active"
                    class="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px]"
                    :class="index === active ? 'bg-surface-hover text-ink-1' : 'text-ink-2'"
                    @mouseenter="active = index"
                    @click="go(item)"
                  >
                    <BrandSource v-if="item.source" :kind="item.source" :size="16" aria-hidden="true" />
                    <component :is="item.icon" v-else class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
                    <span class="flex-1 truncate">{{ item.label }}</span>
                    <span v-if="item.hint" class="font-mono text-[11px] text-ink-5">{{ item.hint }}</span>
                    <CornerDownLeft v-if="index === active" class="size-3.5 text-ink-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Transition>
    </DialogPortal>
  </DialogRoot>
</template>
