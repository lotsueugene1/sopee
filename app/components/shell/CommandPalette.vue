<script setup lang="ts">
import { ArrowRight, BookText, CornerDownLeft, FileDiff, MessageSquareText, MessagesSquare, Search } from 'lucide-vue-next'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, VisuallyHidden } from 'reka-ui'
import { PRIMARY_NAV, SECONDARY_NAV, SETTINGS_TABS } from '~/config/nav'

const { open } = useCommandPalette()
const { revisions, decisions, documents } = useSopee()
const query = ref('')
const active = ref(0)

interface Item { id: string; group: string; label: string; hint?: string; to: string; icon: unknown }

const all = computed<Item[]>(() => [
  ...revisions.value.map((r) => ({ id: r.id, group: 'Updates', label: r.title, hint: r.ref, to: `/review/${r.ref}`, icon: FileDiff })),
  ...decisions.value.map((d) => ({ id: d.id, group: 'Decisions', label: d.summary, hint: d.ref, to: `/decisions/${d.ref}`, icon: MessageSquareText })),
  ...documents.value.map((d) => ({ id: d.id, group: 'SOPs', label: d.title, hint: d.versionLabel ?? '', to: `/library/${d.id}`, icon: BookText })),
  ...[...PRIMARY_NAV, ...SECONDARY_NAV].map((n) => ({ id: n.to, group: 'Go to', label: n.label, to: n.to, icon: ArrowRight })),
  ...SETTINGS_TABS.map((t) => ({ id: t.to, group: 'Go to', label: t.label, hint: 'Settings', to: t.to, icon: ArrowRight })),
  { id: '/account', group: 'Go to', label: 'Your account', hint: 'Name, password, appearance', to: '/account', icon: ArrowRight },
])

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = q ? all.value.filter((i) => `${i.label} ${i.hint ?? ''}`.toLowerCase().includes(q)) : all.value.filter((i) => i.group !== 'Decisions')
  const found = list.slice(0, 40)
  // Anything typed can go to the assistant: first when nothing else matches, otherwise last
  const typed = query.value.trim()
  if (typed.length < 3) return found
  const ask: Item = { id: 'ask', group: 'Assistant', label: `Ask “${typed}”`, to: `/assistant?q=${encodeURIComponent(typed)}`, icon: MessagesSquare }
  return found.length ? [...found, ask] : [ask]
})

const groups = computed(() => {
  const map = new Map<string, { item: Item; index: number }[]>()
  results.value.forEach((item, index) => {
    if (!map.has(item.group)) map.set(item.group, [])
    map.get(item.group)!.push({ item, index })
  })
  return [...map.entries()]
})

watch(query, () => (active.value = 0))
watch(open, (v) => { if (v) { query.value = ''; active.value = 0 } })

function go(item?: Item) {
  if (!item) return
  open.value = false
  navigateTo(item.to)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); active.value = Math.min(active.value + 1, results.value.length - 1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = Math.max(active.value - 1, 0) }
  else if (e.key === 'Enter') { e.preventDefault(); go(results.value[active.value]) }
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
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay backdrop-blur-[1px]" />
      <DialogContent class="fixed top-[14vh] left-1/2 z-50 w-[min(640px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card" @keydown="onKey">
        <VisuallyHidden><DialogTitle>Search Sopee</DialogTitle></VisuallyHidden>
        <div class="flex items-center gap-2.5 border-b-[0.5px] border-line-soft px-4">
          <Search class="size-4 text-ink-4" aria-hidden="true" />
          <input v-model="query" autofocus class="h-12 flex-1 bg-transparent text-[14px] text-ink-1 outline-none placeholder:text-ink-5" placeholder="Search SOPs, decisions, or updates, or ask a question…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="palette-results">
          <kbd class="rounded border-[0.5px] border-line-control px-1.5 text-[11px] text-ink-4">esc</kbd>
        </div>
        <div id="palette-results" role="listbox" class="sp-scroll max-h-[50vh] p-1.5">
          <p v-if="!results.length" class="px-3 py-8 text-center text-[13px] text-ink-4">No results for “{{ query }}”</p>
          <p v-else-if="results.length === 1 && results[0]!.id === 'ask'" class="px-2.5 pt-2 pb-1 text-[12px] text-ink-4">Nothing by that name. The assistant can search inside your documents.</p>
          <div v-for="[group, entries] in groups" :key="group" class="mb-1">
            <p class="sp-label px-2.5 pt-2 pb-1">{{ group }}</p>
            <button
              v-for="{ item, index } in entries"
              :key="item.group + item.id"
              type="button"
              role="option"
              :aria-selected="index === active"
              class="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px]"
              :class="index === active ? 'bg-surface-hover text-ink-1' : 'text-ink-2'"
              @mouseenter="active = index"
              @click="go(item)"
            >
              <component :is="item.icon" class="size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <span class="flex-1 truncate">{{ item.label }}</span>
              <span v-if="item.hint" class="font-mono text-[11px] text-ink-5">{{ item.hint }}</span>
              <CornerDownLeft v-if="index === active" class="size-3.5 text-ink-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
