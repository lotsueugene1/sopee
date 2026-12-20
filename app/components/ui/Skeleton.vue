<script setup lang="ts">
// Shows after 120 ms, so what comes at once never flashes it, and fades in over 150 ms. Each outline
// matches what replaces it, so nothing jumps; screen readers hear `label` once and skip the outlines.
const {
  shape = 'lines', label, count, columns = 5, twoLine = true, avatar = false, pill = false, heading = false, side = true, charts = false, pairs = false, bare = false, grid, areas, wide, cols,
} = defineProps<{
  shape?: 'table' | 'rows' | 'lines' | 'page' | 'sections' | 'figures'
  /** What's loading, as the page says it ("Loading the change…") */
  label: string
  /** How many rows, lines or sections */
  count?: number
  /** A table's columns */
  columns?: number
  /** A table: its least width, as the page's table has it (`min-w-[960px]`), so on a phone the outline
   * is cut off where the table scrolls sideways */
  wide?: string
  /** A table: each column's width, as the page's table has it (`w-[96px]`), where the first doesn't take
   * the room the others leave */
  cols?: string[]
  /** A table: each row's first cell has a second line under it (a reference, a number) */
  twoLine?: boolean
  /** Rows: a picture at the start (a person, where it came from) */
  avatar?: boolean
  /** Rows: a status at the end */
  pill?: boolean
  /** Lines: a heading above them */
  heading?: boolean
  /** A page: a column of details beside its sections */
  side?: boolean
  /** Figures: the sections under them are charts */
  charts?: boolean
  /** Figures: the sections under them go two to a row on wide screens */
  pairs?: boolean
  /** A page: without its title and the line under it, which are on screen already */
  bare?: boolean
  /** A page: its own grid, so its sections stand where the page's will (with `areas`, one section in each) */
  grid?: string
  areas?: string[]
}>()

const shown = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => (timer = setTimeout(() => (shown.value = true), 120)))
onBeforeUnmount(() => clearTimeout(timer))

const ROWS = [38, 52, 44, 60, 41, 48, 56, 36, 50, 45, 58, 40]
const LINES = [78, 60, 70, 52, 82, 64, 48]
const widths = (from: number[], n: number) => Array.from({ length: n }, (_, i) => from[i % from.length]!)
// A table's other columns, and their headings
const CELL = ['w-20', 'w-14', 'w-16', 'w-24']
const HEAD = ['w-16', 'w-20', 'w-14', 'w-20']
const cellOf = (list: string[], c: number) => list[c % list.length]!
// A column the page sets the width of: its bars are shares of it, so they never push it wider
const fixed = (c: number) => !!cols?.[c - 1]
// A section's lines: a card's (a heading, then two lines) and the side column's (seven)
const PAGE = { main: [3, 5], side: [7] }
</script>

<template>
  <div role="status">
    <Transition enter-active-class="transition-opacity duration-150 ease-out motion-reduce:transition-none" enter-from-class="opacity-0">
      <div v-if="shown">
        <span class="sr-only">{{ label }}</span>

        <!-- Cut off, not scrolled: the table's scroller comes with the table -->
        <div v-if="shape === 'table'" class="overflow-hidden" aria-hidden="true">
          <table class="sp-table" :class="wide">
            <thead>
              <tr>
                <th v-for="c in columns" :key="c" :class="cols?.[c - 1]">
                  <span class="sp-shimmer block h-3 rounded-[4px]" :class="!fixed(c) && cellOf(HEAD, c)" :style="fixed(c) ? { width: `${ROWS[c]}%` } : undefined" />
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(w, r) in widths(ROWS, count ?? 12)" :key="r">
                <td v-for="c in columns" :key="c" :class="c === 1 ? ['py-2', !cols && 'w-full'] : 'whitespace-nowrap'">
                  <span v-if="c === 1" class="flex flex-col">
                    <span class="sp-shimmer my-[3px] h-3.5 rounded-[4px]" :style="{ width: `${w}%` }" />
                    <span v-if="twoLine" class="sp-shimmer my-[3px] h-3 w-16 rounded-[4px]" />
                  </span>
                  <span v-else class="sp-shimmer block h-3.5 rounded-[4px]" :class="!fixed(c) && cellOf(CELL, r + c)" :style="fixed(c) ? { width: `${ROWS[(r + c) % ROWS.length]}%` } : undefined" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <ul v-else-if="shape === 'rows'" class="flex flex-col" aria-hidden="true">
          <li v-for="(w, r) in widths(ROWS, count ?? 4)" :key="r" class="flex items-center gap-3 border-b-[0.5px] border-line-soft px-4 py-3 last:border-b-0">
            <span v-if="avatar" class="sp-shimmer size-[18px] shrink-0 rounded-full" />
            <span class="flex min-w-0 flex-1 flex-col gap-1.5">
              <span class="sp-shimmer h-3.5 rounded-[4px]" :style="{ width: `${w + 20}%` }" />
              <span class="sp-shimmer h-3 w-1/3 rounded-[4px]" />
            </span>
            <span v-if="pill" class="sp-shimmer h-6 w-20 shrink-0 rounded-[7px]" />
          </li>
        </ul>

        <div v-else-if="shape === 'lines'" class="flex flex-col gap-4" aria-hidden="true">
          <span v-if="heading" class="sp-shimmer h-4 w-28 rounded-[5px]" />
          <span v-for="(w, i) in widths(LINES, count ?? 7)" :key="i" class="sp-shimmer h-3.5 rounded-[4px]" :style="{ width: `${w}%` }" />
        </div>

        <div v-else-if="shape === 'page'" class="flex flex-col" aria-hidden="true">
          <template v-if="!bare">
            <div class="flex items-center gap-2.5">
              <span class="sp-shimmer h-6 w-72 max-w-[60%] rounded-[6px]" />
              <span class="sp-shimmer h-6 w-20 shrink-0 rounded-[7px]" />
            </div>
            <span class="sp-shimmer mt-2.5 h-3.5 w-80 max-w-full rounded-[4px]" />
          </template>
          <div v-if="grid" :class="[grid, !bare && 'mt-6']">
            <div v-for="(area, k) in areas" :key="area" class="sp-tray min-w-0 self-start" :style="{ gridArea: area }">
              <div class="flex min-h-[43px] items-center pt-3 pr-[11px] pb-[11px] pl-[13px]"><span class="sp-shimmer h-3.5 w-28 rounded-[4px]" /></div>
              <div class="sp-tray-panel gap-3.5 p-4">
                <span v-for="(w, i) in widths(LINES.slice(k), k ? 7 : 5)" :key="i" class="sp-shimmer h-3.5 rounded-[4px]" :style="{ width: `${w}%` }" />
              </div>
            </div>
          </div>
          <div v-else class="grid items-start gap-3" :class="[side && 'lg:grid-cols-[minmax(0,1fr)_320px]', !bare && 'mt-6']">
            <div v-for="(column, k) in side ? [PAGE.main, PAGE.side] : [PAGE.main]" :key="k" class="flex min-w-0 flex-col gap-3">
              <div v-for="(n, s) in column" :key="s" class="sp-tray">
                <div class="flex min-h-[43px] items-center pt-3 pr-[11px] pb-[11px] pl-[13px]"><span class="sp-shimmer h-3.5 w-28 rounded-[4px]" /></div>
                <div class="sp-tray-panel gap-3.5 p-4">
                  <span v-for="(w, i) in widths(LINES, n)" :key="i" class="sp-shimmer h-3.5 rounded-[4px]" :style="{ width: `${w}%` }" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-else-if="shape === 'sections'" class="flex flex-col gap-3" aria-hidden="true">
          <div v-for="s in count ?? 3" :key="s" class="sp-tray">
            <div class="flex min-h-[43px] items-center pt-3 pr-[11px] pb-[11px] pl-[13px]"><span class="sp-shimmer h-3.5 w-28 rounded-[4px]" /></div>
            <div class="sp-tray-panel gap-3.5 p-4">
              <span v-for="(w, i) in widths(LINES.slice(s - 1), 4)" :key="i" class="sp-shimmer h-3.5 rounded-[4px]" :style="{ width: `${w}%` }" />
            </div>
          </div>
        </div>

        <div v-else class="flex flex-col gap-3" aria-hidden="true">
          <div class="sp-tray">
            <div class="flex min-h-[43px] items-center pt-3 pr-[11px] pb-[11px] pl-[13px]"><span class="sp-shimmer h-3.5 w-24 rounded-[4px]" /></div>
            <div class="sp-tray-panel">
              <div class="grid grid-cols-2 lg:grid-cols-4">
                <div
                  v-for="f in 4" :key="f"
                  class="flex min-w-0 flex-col border-line-card px-4 py-3.5 max-lg:odd:border-r-[0.5px] max-lg:[&:nth-child(-n+2)]:border-b-[0.5px]"
                  :class="f < 4 && 'lg:border-r-[0.5px]'"
                >
                  <span class="sp-shimmer h-3.5 w-24 rounded-[4px]" />
                  <span class="sp-shimmer mt-3 h-6 w-16 rounded-[5px]" />
                  <span class="sp-shimmer mt-[22px] h-3 w-28 max-w-full rounded-[4px]" />
                </div>
              </div>
            </div>
          </div>
          <div class="grid gap-3" :class="pairs && 'xl:grid-cols-2'">
            <div v-for="c in count ?? 2" :key="c" class="sp-tray">
              <div class="flex min-h-[43px] items-center pt-3 pr-[11px] pb-[11px] pl-[13px]"><span class="sp-shimmer h-3.5 w-40 rounded-[4px]" /></div>
              <div v-if="charts" class="sp-tray-panel p-3"><span class="sp-shimmer block h-[240px] rounded-[6px]" /></div>
              <div v-else class="sp-tray-panel gap-3.5 p-4">
                <span v-for="(w, i) in widths(LINES.slice(c - 1), 4)" :key="i" class="sp-shimmer h-3.5 rounded-[4px]" :style="{ width: `${w}%` }" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>
