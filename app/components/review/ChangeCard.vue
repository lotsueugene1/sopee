<script setup lang="ts">
import { PhArrowSquareOut } from '@phosphor-icons/vue'
import type { Revision } from '#shared/types/sopee'
import UiTray from '~/components/ui/Tray.vue'

/**
 * One proposed change to a document: where it is, its status, the diff, and who it's waiting
 * on. Change requests list one per document; a decision's page shows the changes it led to.
 * `nested` is for inside another tray: the same content without a frame of its own, so it isn't
 * a box in a box.
 */
// `sources`: the messages it rests on, on a page that lists them
const { revision: r, busy = false, nested = false, sources } = defineProps<{ revision: Revision; busy?: boolean; nested?: boolean; sources?: string[] }>()
const emit = defineEmits<{ approve: [revision: Revision] }>()
const sopee = useSopee()
const { timeAgo } = useFormat()
const viewerId = computed(() => useAuth().user.value?.id ?? '')

const doc = computed(() => sopee.documentById(r.documentId))
const section = computed(() => (r.sectionId ? sopee.sectionById(r.sectionId) ?? null : null))
const where = computed(() => (section.value ? `§${section.value.number} ${section.value.heading}` : undefined))
const title = computed(() => (doc.value ? `${doc.value.number} ${doc.value.title}` : 'A removed document'))

const turn = computed(() => approvalTurn(r, viewerId.value))
</script>

<template>
  <component :is="nested ? 'article' : UiTray" :meta="nested ? undefined : where" :class="nested && 'flex flex-col gap-3 border-t-[0.5px] border-line pt-3.5'" :aria-label="nested ? title : undefined">
    <template v-if="!nested" #title>{{ title }}</template>
    <template v-if="!nested" #actions>
      <UiStatusPill :status="r.status" />
      <UiButton size="sm" variant="ghost" :to="`/review/${r.ref}`">{{ r.ref }} <PhArrowSquareOut aria-hidden="true" /></UiButton>
    </template>
    <header v-if="nested" class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <h3 class="min-w-0 truncate text-[13px]/5 font-medium text-ink-1">{{ title }}</h3>
      <span v-if="where" class="min-w-0 truncate text-[13px]/5 text-ink-4">{{ where }}</span>
      <span class="grow" />
      <UiStatusPill :status="r.status" />
      <UiButton size="sm" variant="ghost" :to="`/review/${r.ref}`">{{ r.ref }} <PhArrowSquareOut aria-hidden="true" /></UiButton>
    </header>
    <div class="flex flex-col gap-3" :class="!nested && 'p-3.5'">
      <UiDiff :before="r.before" :after="r.after" class="max-h-80" :label="`Changes to ${doc?.number ?? r.ref}`" />
      <div class="flex flex-wrap items-center gap-2 text-[12.5px]/5">
        <DecisionSourceChips v-if="sources" :change="r.id" :message-ids="sources" />
        <template v-if="r.status === 'pending' || r.status === 'changes_requested'">
          <span class="text-ink-3">Waiting on {{ turn.waitingOn.join(', ') || 'nobody' }}</span>
          <span class="flex-1" />
          <UiButton v-if="turn.mine" size="sm" variant="primary" :disabled="busy" @click="emit('approve', r)">Approve</UiButton>
          <UiButton size="sm" :to="`/review/${r.ref}`">Review in full</UiButton>
        </template>
        <span v-else-if="r.status === 'approved'" class="text-ink-3">{{ r.changeSetId ? 'Approved: publishes with the rest' : 'Approved' }}</span>
        <span v-else class="text-ink-3">{{ r.status === 'published' ? `Published${r.publishedAt ? ` ${timeAgo(r.publishedAt)}` : ''}` : r.status === 'rejected' ? 'Rejected' : 'Out of date' }}</span>
      </div>
    </div>
  </component>
</template>
