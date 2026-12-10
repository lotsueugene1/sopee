<script setup lang="ts">
import { PhCaretDown, PhCaretUp } from '@phosphor-icons/vue'
import type { NavEntry } from '~/config/nav'

const { entry, current = false, collapsed = false, count, group = null } = defineProps<{
  entry: NavEntry
  current?: boolean
  collapsed?: boolean
  count?: number
  /** Set when the entry has sub-items: whether they are showing */
  group?: 'open' | 'closed' | null
}>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <div
    class="group/item relative flex h-8 shrink-0 items-center rounded-[8px] transition-colors duration-150"
    :class="[collapsed ? 'w-8' : 'w-full', current ? 'bg-surface-raised' : 'hover:bg-surface-hover has-focus-visible:bg-surface-hover']"
  >
    <NuxtLink
      :to="entry.to"
      class="flex h-full min-w-0 flex-1 items-center gap-[11px] rounded-[8px] outline-offset-1"
      :class="collapsed ? 'justify-center' : 'px-2.5'"
      :aria-current="current ? 'page' : undefined"
      :aria-label="collapsed ? entry.label : undefined"
      :title="collapsed ? entry.label : undefined"
    >
      <component :is="entry.icon" :size="18" weight="fill" class="shrink-0 text-ink-3" aria-hidden="true" />
      <template v-if="!collapsed">
        <span
          class="min-w-0 flex-1 truncate text-[13px]/5 tracking-[-0.01em]"
          :class="current ? 'font-medium text-ink-1' : 'text-ink-3 transition-colors group-hover/item:text-ink-2'"
        >{{ entry.label }}</span>
        <span
          v-if="count"
          class="flex h-[18px] min-w-5 shrink-0 items-center justify-center rounded-[5px] border-[0.5px] border-line-strong bg-surface-chip px-1 text-[11px]/3.5 font-medium text-ink-2 tabular-nums"
          :aria-label="`${count} open`"
        >{{ count }}</span>
      </template>
      <span v-else-if="count" class="sr-only">{{ count }} open</span>
    </NuxtLink>
    <button
      v-if="group && !collapsed"
      type="button"
      class="mr-1.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-ink-3 transition-colors hover:bg-surface-raised hover:text-ink-2"
      :aria-expanded="group === 'open'"
      :aria-label="`${group === 'open' ? 'Hide' : 'Show'} ${entry.label}`"
      @click="emit('toggle')"
    >
      <component :is="group === 'open' ? PhCaretUp : PhCaretDown" :size="14" weight="bold" aria-hidden="true" />
    </button>
  </div>
</template>
