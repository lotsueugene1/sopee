<script setup lang="ts">
import type { Component } from 'vue'

/*
 * The block menu that opens when you type "/" in the document editor. The editor keeps focus
 * and passes its arrow keys and Enter here, so typing narrows the list as you go.
 */
type Item = { label: string; hint: string; icon: Component }
const { items, command } = defineProps<{ items: Item[]; command: (item: Item) => void }>()

const active = ref(0)
watch(() => items, () => (active.value = 0))

const list = useTemplateRef<HTMLElement>('list')
watch(active, (i) => nextTick(() => list.value?.children[i]?.scrollIntoView({ block: 'nearest' })))

function onKeyDown(event: KeyboardEvent): boolean {
  if (!items.length) return false
  if (event.key === 'ArrowDown') active.value = (active.value + 1) % items.length
  else if (event.key === 'ArrowUp') active.value = (active.value - 1 + items.length) % items.length
  else if (event.key === 'Enter' || event.key === 'Tab') command(items[active.value]!)
  else return false
  return true
}
defineExpose({ onKeyDown })
</script>

<template>
  <div class="z-50 w-64 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
    <div v-if="items.length" ref="list" class="sp-scroll max-h-75" role="listbox" aria-label="Add a block">
      <button
        v-for="(item, i) in items" :key="item.label" type="button" role="option" :aria-selected="i === active"
        class="sp-menu-item w-full cursor-pointer text-left" :data-highlighted="i === active ? '' : undefined"
        @mousedown.prevent @mousemove="active = i" @click="command(item)"
      >
        <span class="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-card ring-[0.5px] ring-line-card"><component :is="item.icon" aria-hidden="true" /></span>
        <span class="min-w-0">
          <span class="block truncate text-[13px]/5 text-ink-1">{{ item.label }}</span>
          <span class="block truncate text-[11.5px]/4 text-ink-4">{{ item.hint }}</span>
        </span>
      </button>
    </div>
    <p v-else class="px-2 py-1.5 text-[12.5px] text-ink-4">No block by that name</p>
  </div>
</template>
