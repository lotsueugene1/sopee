<script setup lang="ts">
import { PhChatsCircle, PhCheckCircle, PhStack } from '@phosphor-icons/vue'
import { FileText, Link2, MoreHorizontal, ShieldAlert } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import type { ChangeSet, Revision } from '#shared/types/sopee'

/**
 * A change request across documents: each change is approved by its own document's approvers,
 * and all of them publish together once the last is approved. Rejecting one rejects them all.
 */
const { set } = defineProps<{ set: ChangeSet }>()
const sopee = useSopee()
const { timeAgo, calendarDay, today } = useFormat()
const { notify } = useToast()
const viewerId = computed(() => useAuth().user.value?.id ?? '')

const changes = computed(() => set.revisionIds.map((id) => sopee.revisionById(id)).filter((r): r is Revision => !!r)
  .map((r) => ({ r, number: sopee.documentById(r.documentId)?.number ?? '' }))
  .sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true })))
const decision = computed(() => sopee.decisionById(set.decisionId) ?? null)
const approved = computed(() => changes.value.filter((c) => c.r.status === 'approved' || c.r.status === 'published').length)

const mine = computed(() => changes.value.filter((c) => approvalTurn(c.r, viewerId.value).mine))
const status = computed(() => set.status === 'open' ? (changes.value.some((c) => c.r.status === 'changes_requested') ? 'changes_requested' : 'pending') : set.status)

const busy = ref(false)
async function approve(list: Revision[]) {
  busy.value = true
  let last: { error: string | null; status?: string } = { error: null }
  for (const r of list) {
    last = await sopee.act(r.id, 'approve')
    if (last.error) break
  }
  busy.value = false
  if (last.error) return notify(last.error)
  notify(last.status === 'published' ? `Published ${changes.value.length} documents together`
    : last.status === 'stale' ? 'Not published: a document changed since these drafts were written'
    : list.length > 1 ? `Approved ${list.length} changes. Waiting on the other approvers` : 'Approved. Waiting on the other approvers')
}

// Admin override: an admin approves every change still waiting, for its approvers, with one reason; then they publish together
const overriding = ref(false)
const waiting = computed(() => changes.value.map((c) => c.r).filter((r) => r.status === 'pending' || r.status === 'changes_requested'))
const waitingOn = computed(() => [...new Set(waiting.value.flatMap((r) => r.approvers.filter((a) => a.action === 'pending' && a.person.id !== viewerId.value).map((a) => a.person.name)))])
const canOverride = computed(() => set.status === 'open' && sopee.isAdmin.value && waiting.value.length > 0 && waitingOn.value.length > 0
  && waiting.value.every((r) => !(r.proposedBy?.id === viewerId.value && !r.selfApproval)))
async function override(reason: string) {
  busy.value = true
  let last: { error: string | null; status?: string } = { error: null }
  for (const r of waiting.value) {
    last = await sopee.act(r.id, 'approve_all', reason)
    if (last.error) break
  }
  busy.value = false
  if (last.error) return notify(last.error)
  notify(last.status === 'published' ? `Published ${changes.value.length} documents together`
    : last.status === 'stale' ? 'Not published: a document changed since these drafts were written'
    : 'Approved. Waiting on the other approvers')
}
async function copyLink() {
  await navigator.clipboard.writeText(window.location.href)
  notify('Link copied')
}
const menuItem = 'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-ink-1'

const effective = computed(() => set.effectiveOn ? (set.effectiveOn > today() ? `takes effect ${calendarDay(set.effectiveOn)}` : `in force from ${calendarDay(set.effectiveOn)}`) : null)
</script>

<template>
  <div class="flex min-h-full flex-col px-4 pt-7 pb-6 sm:px-8">
    <UiPageHeader>
      <template #actions>
        <UiButton v-if="decision" :to="`/decisions/${decision.ref}`">From {{ decision.ref }}</UiButton>
        <UiButton :to="`/agent?about=change_request:${changes[0]?.r.ref ?? set.ref}`" title="Ask Sopee Agent"><PhChatsCircle weight="fill" aria-hidden="true" /> <span class="max-sm:hidden">Ask</span></UiButton>
        <DropdownMenuRoot>
          <DropdownMenuTrigger class="sp-btn sp-btn-icon" aria-label="More actions"><MoreHorizontal aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="6" class="z-50 w-52 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem :class="menuItem" @select="copyLink"><Link2 class="size-4" aria-hidden="true" /> Copy link</DropdownMenuItem>
              <DropdownMenuItem v-if="decision" :class="menuItem" @select="navigateTo(`/decisions/${decision.ref}`)"><FileText class="size-4" aria-hidden="true" /> View decision {{ decision.ref }}</DropdownMenuItem>
              <template v-if="canOverride">
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem :class="menuItem" :disabled="busy" @select="overriding = true"><ShieldAlert class="size-4" aria-hidden="true" /> Admin override</DropdownMenuItem>
              </template>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </template>
    </UiPageHeader>

    <header class="flex min-w-0 flex-col gap-1">
      <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h1 class="min-w-0 text-[20px]/7 font-medium tracking-[-0.015em] text-pretty text-ink-1">{{ set.title }}</h1>
        <UiStatusPill :status="status" />
      </div>
      <p class="flex flex-wrap items-center gap-x-1.5 text-[13px]/5 tracking-[-0.005em] text-ink-3">
        <span class="font-mono text-[12px] text-ink-4">{{ set.ref }}</span>
        <span aria-hidden="true">·</span>
        <span>{{ changes.length }} documents</span>
        <span aria-hidden="true">·</span>
        <span>proposed by {{ set.createdBy?.name ?? 'a former member' }} {{ timeAgo(set.createdAt) }}</span>
        <template v-if="effective">
          <span aria-hidden="true">·</span>
          <span class="text-ink-2">{{ effective }}</span>
        </template>
      </p>
    </header>

    <section class="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] bg-surface-well px-4 py-3" aria-live="polite">
      <PhStack :size="18" weight="fill" class="shrink-0 text-ink-4 max-sm:hidden" aria-hidden="true" />
      <p class="min-w-0 flex-1 basis-[18rem] text-[13px]/5 text-pretty text-ink-2">
        <template v-if="set.status === 'published'">Published together {{ set.closedAt ? timeAgo(set.closedAt) : '' }}.</template>
        <template v-else-if="set.status === 'rejected'">Rejected: one of its changes was rejected, so none was published.</template>
        <template v-else-if="set.status === 'stale'">Not published: a document changed after these drafts were written. Draft the changes again from the decision.</template>
        <template v-else>Each change goes to its own document’s approvers. Nothing publishes until all {{ changes.length }} are approved; then they publish together. Rejecting one rejects them all.</template>
      </p>
      <span class="flex items-center gap-2 text-[12.5px] text-ink-3">
        <UiMeter :value="changes.length ? approved / changes.length : 0" class="w-24" />
        <span class="font-mono tabular-nums">{{ approved }}/{{ changes.length }} approved</span>
      </span>
      <UiButton v-if="mine.length > 1 && set.status === 'open'" variant="primary" size="sm" :disabled="busy" @click="approve(mine.map((c) => c.r))">
        <PhCheckCircle weight="fill" aria-hidden="true" /> Approve my {{ mine.length }}
      </UiButton>
    </section>

    <p v-if="set.rationale" class="mt-4 max-w-3xl text-[13px]/5 text-pretty text-ink-3">{{ set.rationale }}</p>

    <ol class="mt-4 flex flex-col gap-3">
      <li v-for="{ r } in changes" :key="r.id">
        <ReviewChangeCard :revision="r" :busy="busy" @approve="approve([$event])" />
      </li>
    </ol>
    <ReviewOverrideDialog v-model:open="overriding" :waiting-on="waitingOn" :changes="changes.length" @submit="override" />
  </div>
</template>
