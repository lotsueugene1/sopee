<script setup lang="ts">
/*
 * A chart with its legend and a table-view twin. The table is the
 * WCAG-clean equivalent: every value is readable without hover or colour.
 */
const { title, subtitle, legend = [], columns, rows } = defineProps<{
  title: string
  subtitle?: string
  legend?: { label: string; color: string; shape?: 'rect' | 'line' }[]
  columns: string[]
  rows: (string | number)[][]
}>()

const view = ref<'chart' | 'table'>('chart')
</script>

<template>
  <UiTray :title="title" :meta="subtitle">
    <template #actions>
      <div class="flex h-[26px] items-center gap-0.5 rounded-[7px] border-[0.5px] border-line-soft bg-surface-well p-0.5 shadow-well" role="tablist" aria-label="View">
        <button
          v-for="v in (['chart', 'table'] as const)" :key="v" type="button" role="tab" :aria-selected="view === v"
          class="h-5 cursor-pointer rounded-[5px] px-2 text-[12px]/4 font-medium capitalize transition-colors"
          :class="view === v ? 'bg-surface-pill text-ink-1 shadow-[0_1px_1.5px_rgb(0_0_0/0.18)]' : 'text-ink-3 hover:text-ink-2'"
          @click="view = v"
        >{{ v }}</button>
      </div>
    </template>

    <div v-show="view === 'chart'" class="px-3 pt-3 pb-2">
      <ul v-if="legend.length > 1" class="mb-1 flex flex-wrap gap-x-4 gap-y-1 px-1" aria-label="Legend">
        <li v-for="l in legend" :key="l.label" class="flex items-center gap-1.5 text-[12px] text-ink-3">
          <span v-if="l.shape === 'line'" class="h-0.5 w-3 rounded-full" :style="{ background: l.color }" aria-hidden="true" />
          <span v-else class="size-2.5 rounded-[3px]" :style="{ background: l.color }" aria-hidden="true" />
          {{ l.label }}
        </li>
      </ul>
      <slot />
    </div>

    <div v-show="view === 'table'" class="overflow-x-auto">
      <table class="sp-table">
        <thead><tr><th v-for="c in columns" :key="c">{{ c }}</th></tr></thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i">
            <td v-for="(cell, j) in r" :key="j" :class="typeof cell === 'number' && 'tabular-nums'">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </UiTray>
</template>
