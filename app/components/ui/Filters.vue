<script setup lang="ts">
import { Check, ListFilter } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import type { ListFilters } from '~/composables/useListFilters'

/*
 * A list page's filters, in its toolbar: a Filter button listing what you can filter by, and a
 * chip for each filter in use ("Source: Slack, Teams") that changes or removes it. A filter you've
 * just added opens straight away; closed without a choice, it goes away again. The state is
 * useListFilters'.
 */
const { state, chipsClass } = defineProps<{ state: ListFilters; /** Spacing for the line of filters in use, where the toolbar has none */ chipsClass?: string }>()

const pending = ref<string | null>(null)
const openKey = ref<string | null>(null)
const shown = computed(() => state.facets.filter((f) => state.chosen[f.key]?.length || f.key === pending.value))

function pick(key: string) {
  if (!state.chosen[key]?.length) pending.value = key
  // After the menu has closed, so it doesn't take the focus back from the list opening
  setTimeout(() => (openKey.value = key), 0)
}
function setOpen(key: string, open: boolean) {
  openKey.value = open ? key : openKey.value === key ? null : openKey.value
  if (!open && pending.value === key) pending.value = null
}
function clearAll() {
  pending.value = null
  state.clear()
}
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger class="sp-btn sp-btn-sm" :aria-label="state.active ? `Filter, ${state.active} in use` : 'Filter'">
      <ListFilter aria-hidden="true" /> Filter<span v-if="state.active" class="font-mono text-[11.5px] text-ink-4 tabular-nums">{{ state.active }}</span>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent align="start" :side-offset="6" class="z-50 w-56 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card" @close-auto-focus.prevent>
        <p class="px-2 pt-1 pb-1.5 text-[11.5px] text-ink-4">Filter by</p>
        <DropdownMenuItem
          v-for="f in state.facets" :key="f.key"
          class="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-ink-1 outline-none data-[highlighted]:bg-surface-hover"
          @select="pick(f.key)"
        >
          <span class="min-w-0 flex-1 truncate">{{ f.label }}</span>
          <Check v-if="state.chosen[f.key]?.length" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>

  <!-- The filters in use, on their own line under the toolbar's controls -->
  <div v-if="shown.length" class="order-last flex basis-full flex-wrap items-center gap-1.5" :class="chipsClass">
    <UiPicker
      v-for="f in shown" :key="f.key" variant="filter" :label="f.label" :options="f.options" :single="f.single"
      :placeholder="`Find ${f.label.toLowerCase()}`" :model-value="state.chosen[f.key] ?? []" :open="openKey === f.key"
      @update:model-value="(v) => state.set(f.key, v)" @update:open="(o) => setOpen(f.key, o)" @clear="pending === f.key && (pending = null)"
    />
    <button v-if="state.active" type="button" class="h-7 rounded-md px-2 text-[12.5px] text-ink-3 hover:bg-surface-hover hover:text-ink-1" @click="clearAll">Clear all</button>
  </div>
</template>
