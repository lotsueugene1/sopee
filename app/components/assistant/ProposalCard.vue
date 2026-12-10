<script setup lang="ts">
import { PhArrowSquareOut, PhCheckCircle, PhFilePlus, PhWarning } from '@phosphor-icons/vue'
import { CHANGE_TYPES } from '#shared/workflow'
import { diffRows, diffStats } from '#shared/utils/diff-rows'
import type { AnswerPart } from '~/utils/assistant'

/** A change the assistant drafted. Nothing exists until it's confirmed here. */
const { part } = defineProps<{ part: Extract<AnswerPart, { kind: 'proposal' }> }>()
const { confirm, discard } = useAssistant()
const { canEdit } = useSopee()

const p = computed(() => part.proposal)
const rows = computed(() => diffRows(p.value.before, p.value.after))
const stats = computed(() => diffStats(rows.value))
const actionable = computed(() => canEdit.value && (part.state === 'open' || part.state === 'failed'))
const route = computed(() => p.value.route.stages.map((s) => s.names.join(s.mode === 'all' ? ' and ' : ' or ')))
</script>

<template>
  <article class="overflow-hidden rounded-[10px] border-[0.5px] border-line-card bg-surface-card shadow-tile" :class="part.state === 'discarded' && 'opacity-60'" :aria-label="`Drafted change: ${p.title}`">
    <header class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b-[0.5px] border-line px-3.5 py-2.5">
      <PhFilePlus :size="15" weight="fill" class="shrink-0 text-ink-3" aria-hidden="true" />
      <NuxtLink :to="`/library/${p.documentId}`" class="min-w-0 truncate text-[12.5px] font-medium text-ink-1 hover:underline">{{ p.documentNumber }} {{ p.documentTitle }}</NuxtLink>
      <span class="truncate text-[12.5px] text-ink-4">{{ p.section }}</span>
      <span class="flex-1" />
      <span class="font-mono text-[11.5px] text-ink-4 tabular-nums"><span class="text-ok">+{{ stats.added + stats.modified }}</span> <span class="text-bad">−{{ stats.removed + stats.modified }}</span></span>
    </header>

    <div class="flex flex-col gap-3 px-3.5 py-3">
      <div>
        <p class="text-[13.5px]/5 font-medium text-ink-1">{{ p.title }}</p>
        <p v-if="p.rationale" class="mt-0.5 text-[12.5px]/5 text-pretty text-ink-3">{{ p.rationale }}</p>
      </div>

      <UiDiff :before="p.before" :after="p.after" class="max-h-72" />

      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]/5">
        <dt class="text-ink-4">Kind</dt>
        <dd class="text-ink-2">{{ CHANGE_TYPES[p.changeType].label }}</dd>
        <dt class="text-ink-4">Takes effect</dt>
        <dd class="text-ink-2">{{ p.effectiveOn ?? 'When published' }}</dd>
        <template v-if="p.decisionRef">
          <dt class="text-ink-4">From</dt>
          <dd><NuxtLink :to="`/decisions/${p.decisionRef}`" class="font-mono text-[11.5px] text-ink-2 hover:underline">{{ p.decisionRef }}</NuxtLink></dd>
        </template>
        <dt class="text-ink-4">Approvers</dt>
        <dd class="text-ink-2">
          <span v-if="route.length">{{ route.join(' → ') }}</span>
          <span v-else class="text-warn">Nobody can approve this under the current rules</span>
          <span class="block text-[11.5px] text-ink-4">{{ p.route.rule }}</span>
        </dd>
      </dl>

      <p v-if="p.openOnSection.length && part.state === 'open'" class="flex items-start gap-1.5 text-[12.5px]/5 text-warn">
        <PhWarning :size="14" weight="fill" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ p.openOnSection.join(', ') }} already {{ p.openOnSection.length > 1 ? 'change' : 'changes' }} this section.</span>
      </p>
    </div>

    <footer class="flex flex-wrap items-center gap-2 border-t-[0.5px] border-line bg-surface-foot px-3.5 py-2.5" aria-live="polite">
      <template v-if="part.state === 'created'">
        <PhCheckCircle :size="15" weight="fill" class="text-ok" aria-hidden="true" />
        <span class="text-[12.5px] text-ink-2">Created <NuxtLink :to="`/review/${part.ref}`" class="font-mono text-[11.5px] font-medium text-ink-1 hover:underline">{{ part.ref }}</NuxtLink><template v-if="part.waitingOn"> · waiting on {{ part.waitingOn }}</template></span>
        <span class="flex-1" />
        <UiButton size="sm" variant="ghost" :to="`/review/${part.ref}`">Open <PhArrowSquareOut aria-hidden="true" /></UiButton>
      </template>
      <span v-else-if="part.state === 'discarded'" class="text-[12.5px] text-ink-4">Discarded</span>
      <template v-else-if="actionable || part.state === 'creating'">
        <span v-if="part.error" class="basis-full text-[12.5px]/5 text-bad" role="alert">{{ part.error }}</span>
        <UiButton size="sm" variant="primary" :disabled="part.state === 'creating'" @click="confirm(part)">{{ part.state === 'creating' ? 'Creating…' : 'Create change request' }}</UiButton>
        <UiButton size="sm" variant="ghost" :disabled="part.state === 'creating'" @click="discard(part)">Discard</UiButton>
        <span class="ml-auto text-[11.5px] text-ink-4 max-sm:hidden">Goes to the approvers above</span>
      </template>
      <span v-else class="text-[12.5px] text-ink-4">Only editors can create change requests.</span>
    </footer>
  </article>
</template>
