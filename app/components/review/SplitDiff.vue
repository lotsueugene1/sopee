<script setup lang="ts">
import { PhFileText } from '@phosphor-icons/vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import type { Revision, SopDocument, SopSection } from '#shared/types/sopee'
import { diffRows, diffStats } from '#shared/utils/diff-rows'

// `sources`: the messages it rests on
const { revision, document, section = null, sources } = defineProps<{ revision: Revision; document: SopDocument; section?: SopSection | null; sources?: string[] }>()
const whole = computed(() => revision.kind === 'document')
const first = computed(() => whole.value && revision.baseVersion === 0)
/** What the change is to: one section, the whole document, or its first version */
const scope = computed(() => (first.value ? 'First version' : whole.value ? 'Whole document' : section ? `§${section.number} ${section.heading}` : 'A section a later version removed'))
const tab = ref('diff')

const rows = computed(() => diffRows(revision.before, revision.after))
const stats = computed(() => diffStats(rows.value))
const changeCount = computed(() => stats.value.added + stats.value.removed + stats.value.modified)
const changes = computed(() => rows.value.filter((r) => r.kind !== 'same'))
const joined = (segments: { text: string }[] | null) => (segments ?? []).map((s) => s.text).join('')
</script>

<template>
  <UiTray :title="`${document.number} ${document.title}`" :meta="scope" :icon="PhFileText" class="min-h-0">
    <template #actions>
      <DecisionSourceChips v-if="sources" :change="revision.id" :message-ids="sources" />
      <span class="hidden text-[12px] text-ink-4 tabular-nums sm:inline">
        <span class="text-ok">+{{ stats.added + stats.modified }}</span> <span class="text-bad">−{{ stats.removed + stats.modified }}</span>
      </span>
    </template>

    <TabsRoot v-model="tab" class="flex min-h-0 flex-1 flex-col">
      <TabsList class="sp-tabs" aria-label="Revision views">
        <TabsTrigger value="diff" class="sp-tab">Diff</TabsTrigger>
        <TabsTrigger value="full" class="sp-tab">Full document</TabsTrigger>
        <TabsTrigger value="changes" class="sp-tab">Changes <span class="font-mono text-[11.5px] text-ink-4 tabular-nums">{{ changeCount }}</span></TabsTrigger>
      </TabsList>

      <TabsContent value="diff" class="sp-scroll min-h-0 flex-1 p-3">
        <UiDiff :before="revision.before" :after="revision.after" :heading="section ? `${section.number} ${section.heading}` : whole ? document.title : 'Removed section'" :label="`Changes to ${document.number}`" />
      </TabsContent>

      <TabsContent value="full" class="sp-scroll min-h-0 flex-1 px-5 py-4">
        <article class="mx-auto max-w-[680px]">
          <h2 class="text-[18px] font-medium tracking-[-0.01em] text-ink-1">{{ document.title }}</h2>
          <p class="mt-0.5 text-[12px] text-ink-4">
            <template v-if="whole && revision.status === 'published'">The document as this change published it.</template>
            <template v-else-if="first">The first version, as it will be published once approved.</template>
            <template v-else-if="whole">The whole new version, replacing <span class="font-mono">{{ document.versionLabel }}</span> once approved.</template>
            <template v-else-if="revision.status === 'published'">The highlighted section is as this change published it; the others show today’s text.</template>
            <template v-else>Current version <span class="font-mono">{{ document.versionLabel }}</span>, with this change applied. Approving publishes it as a new version.</template>
          </p>
          <div v-if="whole" class="sp-prose mt-5" v-html="renderMarkdown(revision.after)" />
          <template v-else>
            <section v-for="s in document.sections" :key="s.id" class="mt-5" :class="s.id === section?.id && '-mx-3 rounded-[10px] bg-diff-add px-3 py-3'">
              <h3 v-if="s.heading" class="sp-prose !text-[14px] font-medium !text-ink-1">{{ s.number }} {{ s.heading }}</h3>
              <div class="sp-prose mt-1.5" v-html="renderMarkdown(s.id === section?.id ? revision.after : s.body)" />
              <p v-if="s.id === section?.id" class="mt-2 text-[11px] font-medium text-ok">Proposed change</p>
            </section>
          </template>
        </article>
      </TabsContent>

      <TabsContent value="changes" class="sp-scroll min-h-0 flex-1 p-4">
        <ol class="flex flex-col gap-3">
          <li v-for="(c, i) in changes" :key="i" class="rounded-[10px] border-[0.5px] border-line-card p-3.5">
            <p class="sp-label mb-2">Change {{ i + 1 }} · {{ c.kind === 'mod' ? 'Modified' : c.kind === 'add' ? 'Added' : 'Removed' }}</p>
            <div v-if="c.left" class="sp-prose rounded-md bg-diff-del px-2.5 py-1.5 line-through decoration-bad/50 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" v-html="renderMarkdown(joined(c.left))" />
            <div v-if="c.right" class="sp-prose mt-1.5 rounded-md bg-diff-add px-2.5 py-1.5 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" v-html="renderMarkdown(joined(c.right))" />
          </li>
        </ol>
      </TabsContent>
    </TabsRoot>
  </UiTray>
</template>
