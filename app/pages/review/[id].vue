<script setup lang="ts">
import { PhBooks, PhChatsCircle, PhPencilSimple } from '@phosphor-icons/vue'
import { FileText, Link2, MoreHorizontal, ShieldAlert, XCircle } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { changeSources, sourceMessages } from '#shared/decisions'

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
provideSourceFocus(() => (decision.value && conversation.value ? sourceMessages(decision.value, conversation.value.messages).map((m) => m.id) : []))
const sources = computed(() => (decision.value ? changeSources(decision.value, revision.value?.sectionId ?? null) : undefined))

// The version this change became, once published, and when it takes effect
const publishedVersion = computed(() => document.value.versions?.find((v) => v.revisionId === revision.value!.id) ?? null)
const effective = computed(() => effectiveNote(revision.value!.effectiveOn, publishedVersion.value ? labelDay(publishedVersion.value.label) : null, today(), calendarDay))

definePageMeta({ crumbs: ({ params, sopee }) => [{ label: 'Change requests', to: '/review' }, { label: (sopee.changeSetByRef(String(params.id)) ?? sopee.revisionByRef(String(params.id)))?.ref ?? String(params.id) }] })
// A whole-document draft has no title until its author writes what's changing
const heading = computed(() => changeSet.value ? changeSet.value.title : revision.value!.title || (wholeDocument.value ? `${revision.value!.baseVersion === 0 ? 'First version' : 'New version'} of ${document.value.title}` : 'Untitled change'))
useHead({ title: () => `${heading.value} · Sopee` })

const requesting = ref(false)
const { notify } = useToast()

// Editing the draft: a whole document on its own page, one section's text right here in place of the diff
const editing = ref(false)
const draftText = ref('')
const takesEffect = ref<string | null>(null)
const saving = ref(false)
function edit() {
  if (wholeDocument.value) return navigateTo(`/library/${document.value.id}?edit=1`)
  draftText.value = revision.value!.after
  takesEffect.value = revision.value!.effectiveOn ?? null
  editing.value = true
}
async function saveDraft() {
  saving.value = true
  const r = await sopee.updateDraft(revision.value!.id, draftText.value.trim(), takesEffect.value)
  saving.value = false
  notify(r.error ?? 'Draft updated')
  if (!r.error) editing.value = false
}
// Tiptap is large: keep it out of the page chunk, and warm it once the page is idle so "Edit draft" opens at once
onMounted(() => {
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500))
  idle(() => void import('~/components/library/Editor.vue'))
})

const busy = ref(false)
async function perform(fn: () => Promise<{ error: string | null; status?: string }>, ok: (status?: string) => string) {
  busy.value = true
  const r = await fn()
  busy.value = false
  notify(r.error ?? ok(r.status))
}
const approve = (mode: 'approve' | 'approve_all', note?: string) =>
  perform(() => sopee.act(revision.value!.id, mode, note), (s) =>
    s === 'published' ? (partOf.value ? `Published all ${partOf.value.revisionIds.length} documents in ${partOf.value.ref} together` : `Published ${document.value.title} as version ${document.value.versionLabel ?? 'today'}`)
    : s === 'stale' ? `Not published: the ${wholeDocument.value ? 'document' : 'section'} changed since this draft was written`
    : s === 'approved' && partOf.value ? `Approved. Publishes with the rest of ${partOf.value.ref} once they’re approved`
    : 'Approved. Waiting for the next approver')
const requestChanges = (note: string) => perform(() => sopee.act(revision.value!.id, 'request_changes', note), () => 'Sent back for a redraft')
const reject = () => perform(() => sopee.act(revision.value!.id, 'reject'), () => 'Revision rejected')
async function copyLink() {
  await navigator.clipboard.writeText(window.location.href)
  notify('Link copied')
}

// Admin override: an admin approves every remaining step for its approvers, giving a reason (the database insists on one)
const overriding = ref(false)
const waitingOn = computed(() => [...new Set((revision.value?.approvers ?? []).filter((a) => a.action === 'pending' && a.person.id !== viewerId.value).map((a) => a.person.name))])
const canOverride = computed(() => !!revision.value && sopee.isAdmin.value && (revision.value.status === 'pending' || revision.value.status === 'changes_requested')
  && waitingOn.value.length > 0 && !(revision.value.proposedBy?.id === viewerId.value && !revision.value.selfApproval))
const override = (reason: string) => approve('approve_all', reason)

const canReject = computed(() => !!revision.value && (revision.value.status === 'pending' || revision.value!.status === 'changes_requested') && (sopee.isAdmin.value || revision.value!.approvers.some((a) => a.person.id === viewerId.value)))

const menuItem = 'flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-ink-1'
</script>

<template>
  <ReviewChangeSet v-if="changeSet" :set="changeSet" />
  <div v-else-if="revision" class="flex min-h-full flex-col px-4 pt-7 pb-6 sm:px-8 2xl:h-full 2xl:min-h-0">
    <UiPageHeader>
      <template #actions>
        <UiButton :to="`/agent?about=change_request:${revision.ref}`" title="Ask Sopee Agent about this change request"><PhChatsCircle weight="fill" aria-hidden="true" /> <span class="max-sm:hidden">Ask</span></UiButton>
        <UiButton :to="`/library/${document.id}`"><PhBooks weight="fill" aria-hidden="true" /> Open {{ document.number }}</UiButton>
        <DropdownMenuRoot>
          <DropdownMenuTrigger class="sp-btn sp-btn-icon" aria-label="More actions"><MoreHorizontal aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="6" class="z-50 w-52 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem :class="menuItem" @select="copyLink"><Link2 class="size-4" aria-hidden="true" /> Copy link</DropdownMenuItem>
              <DropdownMenuItem v-if="decision" :class="menuItem" @select="navigateTo(`/decisions/${decision.ref}`)"><FileText class="size-4" aria-hidden="true" /> View decision {{ decision.ref }}</DropdownMenuItem>
              <template v-if="canOverride || canReject">
                <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
              </template>
              <DropdownMenuItem v-if="canOverride" :class="menuItem" @select="overriding = true"><ShieldAlert class="size-4" aria-hidden="true" /> Admin override</DropdownMenuItem>
              <template v-if="canReject">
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
        [grid-template-areas:'diff'_'decide']
        xl:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] xl:[grid-template-areas:'decide_diff']
        2xl:grid-cols-[minmax(340px,400px)_minmax(0,1fr)]"
    >
      <UiTray
        v-if="editing && section" :icon="PhPencilSimple" :title="`${document.number} ${document.title}`" :meta="`Editing §${section.number} ${section.heading}`"
        class="self-start [grid-area:diff]"
      >
        <div>
          <LazyLibraryEditor :markdown="revision.after" compact autofocus @change="draftText = $event" />
        </div>
        <div class="border-t-[0.5px] border-line-soft px-4 py-3">
          <SopEffectiveDate id="draft-effective-on" v-model="takesEffect" />
        </div>
        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p class="mr-auto text-[12px] text-ink-4">Your edit replaces the draft and is recorded in the audit log.</p>
          <UiButton :disabled="saving" @click="editing = false">Cancel</UiButton>
          <UiButton variant="primary" :disabled="saving" @click="saveDraft">{{ saving ? 'Saving…' : 'Save draft' }}</UiButton>
        </div>
      </UiTray>
      <ReviewSplitDiff v-else :revision="revision" :document="document" :section="section" :sources="sources" class="min-h-0 [grid-area:diff]" />
      <ReviewDecisionPanel :revision="revision" :decision="decision" :conversation="conversation" :viewer-id="viewerId" :is-admin="sopee.isAdmin.value" :can-edit="sopee.canEdit.value" :busy="busy" :published-label="publishedVersion?.label" class="min-h-0 [grid-area:decide]" @approve="approve" @edit="edit" @request-changes="requesting = true" />
    </div>

    <ReviewRequestChangesDialog v-model:open="requesting" @submit="requestChanges" />
    <ReviewOverrideDialog v-model:open="overriding" :waiting-on="waitingOn" @submit="override" />
  </div>
</template>
