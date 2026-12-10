<script setup lang="ts">
import { PhBooks, PhChatsCircle } from '@phosphor-icons/vue'
import { FileText, Link2, MoreHorizontal, XCircle } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'

const { timeAgo, calendarDay, today } = useFormat()

const route = useRoute()
const sopee = useSopee()
const viewerId = computed(() => useAuth().user.value?.id ?? '')

// A change request across documents (CR-…) has its own view; its changes keep theirs (REV-…)
const changeSet = computed(() => sopee.changeSetByRef(String(route.params.id)) ?? null)
const revision = computed(() => (changeSet.value ? undefined : sopee.revisionByRef(String(route.params.id))))
if (!revision.value && !changeSet.value) throw createError({ statusCode: 404, statusMessage: 'Change request not found', fatal: true })
const partOf = computed(() => sopee.changeSetById(revision.value?.changeSetId) ?? null)

const decision = computed(() => sopee.decisionById(revision.value!.decisionId) ?? null)
const document = computed(() => sopee.documentById(revision.value!.documentId)!)
// Null for a whole-document change, or when a later version removed the section
const section = computed(() => (revision.value!.sectionId ? sopee.sectionById(revision.value!.sectionId) ?? null : null))
const wholeDocument = computed(() => revision.value!.kind === 'document')
const conversation = computed(() => sopee.conversationById(decision.value?.conversationId) ?? null)

// The version this change became, once published, and when it takes effect
const publishedVersion = computed(() => document.value.versions?.find((v) => v.revisionId === revision.value!.id) ?? null)
const effective = computed(() => effectiveNote(revision.value!.effectiveOn, publishedVersion.value ? labelDay(publishedVersion.value.label) : null, today(), calendarDay))

definePageMeta({ crumbs: ({ params, sopee }) => [{ label: 'Change requests', to: '/review' }, { label: (sopee.changeSetByRef(String(params.id)) ?? sopee.revisionByRef(String(params.id)))?.ref ?? String(params.id) }] })
// A whole-document draft has no title until its author writes what's changing
const heading = computed(() => changeSet.value ? changeSet.value.title : revision.value!.title || (wholeDocument.value ? `${revision.value!.baseVersion === 0 ? 'First version' : 'New version'} of ${document.value.title}` : 'Untitled change'))
useHead({ title: () => `${heading.value} · Sopee` })

const editing = ref(false)
// Tiptap is ~185 kB gzipped: keep it out of the page chunk, warm it once the page is idle so
// "Edit draft" still opens instantly, and mount the dialog only after it is first opened.
const loadEditor = () => import('~/components/review/EditDraftDialog.vue')
const EditDraftDialog = defineAsyncComponent(loadEditor)
const editorMounted = ref(false)
watch(editing, (v) => v && (editorMounted.value = true))
onMounted(() => {
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500))
  idle(() => void loadEditor())
})
const requesting = ref(false)
// Whole-document drafts are edited in the full editor; section changes in the dialog
function edit() {
  if (wholeDocument.value) return navigateTo(`/library/${document.value.id}/edit`)
  editing.value = true
}
const { notify } = useToast()

const busy = ref(false)
async function perform(fn: () => Promise<{ error: string | null; status?: string }>, ok: (status?: string) => string) {
  busy.value = true
  const r = await fn()
  busy.value = false
  notify(r.error ?? ok(r.status))
}
const approve = (mode: 'approve' | 'approve_all') =>
  perform(() => sopee.act(revision.value!.id, mode), (s) =>
    s === 'published' ? (partOf.value ? `Published all ${partOf.value.revisionIds.length} documents in ${partOf.value.ref} together` : `Published ${document.value.title} as version ${document.value.versionLabel ?? 'today'}`)
    : s === 'stale' ? `Not published: the ${wholeDocument.value ? 'document' : 'section'} changed since this draft was written`
    : s === 'approved' && partOf.value ? `Approved. Publishes with the rest of ${partOf.value.ref} once they’re approved`
    : 'Approved. Waiting for the next approver')
const requestChanges = (note: string) => perform(() => sopee.act(revision.value!.id, 'request_changes', note), () => 'Sent back for a redraft')
const reject = () => perform(() => sopee.act(revision.value!.id, 'reject'), () => 'Revision rejected')
const saveDraft = (md: string, effectiveOn: string | null) => perform(() => sopee.updateDraft(revision.value!.id, md, effectiveOn), () => 'Draft updated')
async function copyLink() {
  await navigator.clipboard.writeText(window.location.href)
  notify('Link copied')
}

const canReject = computed(() => !!revision.value && (revision.value.status === 'pending' || revision.value!.status === 'changes_requested') && (sopee.isAdmin.value || revision.value!.approvers.some((a) => a.person.id === viewerId.value)))

const menuItem = 'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-ink-1'
</script>

<template>
  <ReviewChangeSet v-if="changeSet" :set="changeSet" />
  <div v-else-if="revision" class="flex min-h-full flex-col px-4 pt-7 pb-6 sm:px-8 2xl:h-full 2xl:min-h-0">
    <UiPageHeader>
      <template #actions>
        <UiButton :to="`/assistant?about=change_request:${revision.ref}`" title="Ask the assistant about this change request"><PhChatsCircle weight="fill" aria-hidden="true" /> <span class="max-sm:hidden">Ask</span></UiButton>
        <UiButton :to="`/library/${document.id}`"><PhBooks weight="fill" aria-hidden="true" /> Open {{ document.number }}</UiButton>
        <DropdownMenuRoot>
          <DropdownMenuTrigger class="sp-btn sp-btn-icon" aria-label="More actions"><MoreHorizontal aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="6" class="z-50 w-52 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem :class="menuItem" @select="copyLink"><Link2 class="size-4" aria-hidden="true" /> Copy link</DropdownMenuItem>
              <DropdownMenuItem v-if="decision" :class="menuItem" @select="navigateTo(`/decisions/${decision.ref}`)"><FileText class="size-4" aria-hidden="true" /> View decision {{ decision.ref }}</DropdownMenuItem>
              <template v-if="canReject">
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
                <DropdownMenuItem :class="[menuItem, '!text-bad']" @select="reject"><XCircle class="size-4" aria-hidden="true" /> Reject revision</DropdownMenuItem>
              </template>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </template>
    </UiPageHeader>

    <header class="flex min-w-0 flex-col gap-1">
      <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h1 class="min-w-0 text-[20px]/7 font-medium tracking-[-0.015em] text-pretty text-ink-1">{{ heading }}</h1>
        <UiStatusPill :status="revision.status" />
      </div>
      <p class="flex flex-wrap items-center gap-x-1.5 text-[13px]/5 tracking-[-0.005em] text-ink-3">
        <span class="font-mono text-[12px] text-ink-4">{{ revision.ref }}</span>
        <span aria-hidden="true">·</span>
        <template v-if="decision">
          <span>Detected in {{ sourceLabel[decision.source] }} {{ decision.channel }}</span>
        </template>
        <span v-else>Proposed by {{ revision.proposedBy?.name ?? 'a former member' }}</span>
        <span aria-hidden="true">·</span>
        <span>created {{ timeAgo(revision.createdAt) }}</span>
        <template v-if="effective">
          <span aria-hidden="true">·</span>
          <span class="text-ink-2">{{ effective.charAt(0).toLowerCase() + effective.slice(1) }}</span>
        </template>
        <template v-if="partOf">
          <span aria-hidden="true">·</span>
          <span>part of <NuxtLink :to="`/review/${partOf.ref}`" class="font-mono text-[12px] text-ink-2 hover:underline">{{ partOf.ref }}</NuxtLink>, publishes with {{ partOf.revisionIds.length - 1 }} other {{ partOf.revisionIds.length === 2 ? 'change' : 'changes' }}</span>
        </template>
      </p>
    </header>

    <!-- Why · What changed · Decide -->
    <div
      class="mt-6 grid min-h-0 flex-1 gap-3
        [grid-template-areas:'diff'_'decide'_'convo']
        xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] xl:[grid-template-areas:'convo_diff'_'decide_diff']
        2xl:grid-cols-[minmax(300px,360px)_minmax(0,1fr)_minmax(340px,400px)] 2xl:[grid-template-areas:'convo_diff_decide']"
    >
      <ReviewConversation v-if="decision && conversation" :conversation="conversation" :decision="decision" class="min-h-0 [grid-area:convo]" />
      <ReviewProposal v-else :revision="revision" class="min-h-0 [grid-area:convo]" />
      <ReviewSplitDiff :revision="revision" :document="document" :section="section" class="min-h-0 [grid-area:diff]" />
      <ReviewDecisionPanel :revision="revision" :decision="decision" :conversation="conversation" :viewer-id="viewerId" :is-admin="sopee.isAdmin.value" :can-edit="sopee.canEdit.value" :busy="busy" :published-label="publishedVersion?.label" class="min-h-0 [grid-area:decide]" @approve="approve" @edit="edit" @request-changes="requesting = true" />
    </div>

    <EditDraftDialog
      v-if="editorMounted && section" v-model:open="editing" :markdown="revision.after" :effective-on="revision.effectiveOn ?? null"
      :heading="`${document.number} ${document.title} §${section.number} ${section.heading}`" @save="saveDraft"
    />
    <ReviewRequestChangesDialog v-model:open="requesting" @submit="requestChanges" />
  </div>
</template>
