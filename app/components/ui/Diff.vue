<script setup lang="ts">
import { diffRows } from '#shared/utils/diff-rows'

/**
 * Current and proposed text side by side, paragraph by paragraph, with the changed words
 * marked. The one diff view: the review page's Diff tab, change requests, impact drafts and the
 * assistant's proposals all use it. Its own width decides the layout, so in a narrow panel it
 * folds into one column (unchanged paragraphs once, removed above added).
 */
const { before, after, heading = '', label = 'Changes' } = defineProps<{ before: string; after: string; heading?: string; label?: string }>()
const rows = computed(() => diffRows(before, after))
const joined = (segments: { text: string }[] | null) => (segments ?? []).map((s) => s.text).join('')
</script>

<template>
  <div class="@container sp-scroll" role="group" :aria-label="label">
    <!-- One grid: each diff row spans both columns, so the two panes stay aligned -->
    <div class="grid gap-x-3 @xl:grid-cols-2">
      <div
        v-for="side in ['Current version', 'Proposed version']" :key="side"
        class="rounded-t-[10px] border-[0.5px] border-b-0 border-line-card bg-surface-card px-4 pt-3.5 pb-2"
        :class="side.startsWith('Proposed') && '@max-xl:hidden'"
      >
        <span v-if="side.startsWith('Current')" class="flex gap-1.5 @xl:hidden"><UiPill tone="idle">Current</UiPill><UiPill tone="ok">Proposed</UiPill></span>
        <UiPill :tone="side.startsWith('Current') ? 'idle' : 'ok'" :class="side.startsWith('Current') && '@max-xl:hidden'">{{ side }}</UiPill>
        <h3 v-if="heading" class="mt-3 text-[14px] font-medium text-ink-1">{{ heading }}</h3>
      </div>

      <template v-for="(row, i) in rows" :key="i">
        <div
          v-for="side in (['left', 'right'] as const)" :key="side"
          class="border-x-[0.5px] border-line-card bg-surface-card px-2.5 py-1.5"
          :class="((side === 'right' && row.kind === 'same') || !row[side]) && '@max-xl:hidden'"
        >
          <div
            v-if="row[side]"
            class="sp-prose relative rounded-md px-2.5 py-1.5"
            :class="{
              'bg-diff-del': side === 'left' && row.kind !== 'same',
              'bg-diff-add': side === 'right' && row.kind !== 'same',
            }"
          >
            <span v-if="row.kind !== 'same'" class="absolute top-1.5 -left-0.5 w-3 text-center font-mono text-[12px] font-semibold" :class="side === 'left' ? 'text-bad' : 'text-ok'" aria-hidden="true">{{ side === 'left' ? '−' : '+' }}</span>
            <!-- Whole blocks (unchanged, added, removed) read as formatted text; edited ones show what changed word by word.
                 mt-0: the sign before them is not a paragraph, so prose spacing must not push the text below it -->
            <div v-if="row.kind !== 'mod'" :class="[row.kind !== 'same' && 'pl-2', row.kind === 'del' && 'line-through decoration-bad/60']" class="mt-0! [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" v-html="renderMarkdown(joined(row[side]))" />
            <p v-else class="mt-0! pl-2 whitespace-pre-wrap">
              <template v-for="(seg, j) in row[side]" :key="j">
                <mark
                  v-if="seg.changed"
                  class="rounded-[3px] px-0.5 text-ink-1"
                  :class="side === 'left' ? 'bg-diff-del-mark line-through decoration-bad/60' : 'bg-diff-add-mark font-medium'"
                >{{ seg.text }}</mark>
                <span v-else>{{ seg.text }}</span>
              </template>
            </p>
            <span class="sr-only">{{ row.kind === 'same' ? '' : side === 'left' ? '(removed)' : '(added)' }}</span>
          </div>
          <div v-else class="h-full min-h-8 rounded-md bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--line-soft)_6px_7px)]" aria-hidden="true" />
        </div>
      </template>

      <div v-for="side in 2" :key="`foot-${side}`" class="h-3 rounded-b-[10px] border-[0.5px] border-t-0 border-line-card bg-surface-card" :class="side === 2 && '@max-xl:hidden'" />
    </div>
  </div>
</template>
