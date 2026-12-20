<script setup lang="ts">
import { MessageSquareQuote, TriangleAlert } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { CHANGE_TYPES, changeSource, type ChangeType } from '#shared/workflow'
import { diffRows } from '#shared/utils/diff-rows'
import type { Decision } from '#shared/types/sopee'

/*
 * Propose a change to one SOP section. The server routes it through the approval rules; the
 * panel on the right runs the same routing as you type, so you see who will be asked before sending.
 */
const open = defineModel<boolean>('open', { default: false })
const { documentId = null, sectionId = null, decision = null } = defineProps<{ documentId?: string | null; sectionId?: string | null; decision?: Decision | null }>()

const sopee = useSopee()
const { documents, members, orgId } = sopee
const { notify } = useToast()

const form = reactive({ documentId: '', sectionId: '', title: '', rationale: '', after: '', teams: [] as string[], changeType: '' as ChangeType | '', effectiveOn: null as string | null })
const error = ref('')
const sending = ref(false)
const tried = ref(false)

// Only published documents take section changes: drafts are edited whole, the archive is read-only
const proposable = computed(() => documents.value.filter((d) => d.status === 'published'))
const doc = computed(() => proposable.value.find((d) => d.id === form.documentId))
const docOptions = computed(() => proposable.value.map((d) => ({ value: d.id, label: `${d.number} ${d.title}` })))
const sectionOptions = computed(() => (doc.value?.sections ?? []).map((s) => ({ value: s.id, label: `${s.number} ${s.heading}` })))
const section = computed(() => doc.value?.sections.find((s) => s.id === form.sectionId))

function reset() {
  const d = proposable.value.find((x) => x.id === documentId)
    ?? (decision ? proposable.value.find((x) => x.team && decision.impactedTeams.includes(x.team)) : undefined) ?? proposable.value[0]
  form.documentId = d?.id ?? ''
  form.sectionId = (d?.sections.find((s) => s.id === sectionId) ?? d?.sections[0])?.id ?? ''
  form.after = section.value?.body ?? ''
  form.title = decision?.summary.slice(0, 140) ?? ''
  form.rationale = decision ? [decision.rationale, decision.quote && `“${decision.quote}”`].filter(Boolean).join('\n\n').slice(0, 2000) : ''
  form.teams = decision?.impactedTeams.length ? [...decision.impactedTeams] : d?.team ? [d.team] : []
  form.changeType = ''
  form.effectiveOn = null
  error.value = ''
  tried.value = false
}
watch(open, (v) => v && reset(), { immediate: true })

function pickDocument(id: string) {
  const prev = doc.value
  form.documentId = id
  // Teams follow the SOP unless they came from a decision or were changed by hand
  if (!decision && (!form.teams.length || (form.teams.length === 1 && form.teams[0] === prev?.team))) form.teams = doc.value?.team ? [doc.value.team] : []
  pickSection(doc.value?.sections[0]?.id ?? '')
}
function pickSection(id: string) {
  const prev = section.value
  form.sectionId = id
  // Start from the section's text, unless there are edits worth keeping
  if (!prev || form.after.trim() === prev.body.trim() || !form.after.trim()) form.after = section.value?.body ?? ''
}

const changes = computed(() => (section.value ? diffRows(section.value.body, form.after).filter((r) => r.kind !== 'same') : []))
const teamsInUse = computed(() => [...members.value.map((m) => m.team), ...documents.value.map((d) => d.team ?? '')])

// ── who will approve ──────────────────────────────────────────────────────────────────────
const { preview } = useApprovalPreview(() => doc.value && {
  documentId: doc.value.id,
  documentOwnerId: doc.value.owner?.id ?? null,
  impactedTeams: form.teams,
  text: [decision?.summary, form.title.trim(), form.rationale.trim(), form.after].filter(Boolean).join('\n'),
  confidence: decision?.confidence ?? 1,
  source: decision ? changeSource(decision.source) : 'person',
  changeType: form.changeType || null,
})

// ── send ──────────────────────────────────────────────────────────────────────────────────
const problems = computed(() => {
  const p: string[] = []
  if (!section.value) p.push('Choose the SOP section to change.')
  else if (!changes.value.length) p.push('Edit the section text. It’s the same as the current version.')
  if (form.title.trim().length < 3) p.push('Give the change a short title.')
  if (!form.changeType) p.push('Choose what kind of change this is.')
  if (!form.rationale.trim()) p.push('Say why it’s changing, so approvers have context.')
  if (preview.value && !preview.value.stages.length) p.push('Nobody can approve this under the current rules.')
  return p
})

async function send() {
  tried.value = true
  error.value = ''
  if (problems.value.length || sending.value) return
  sending.value = true
  try {
    const r = await api<{ ref: string; stages: { label: string }[] }>('/api/revisions', {
      orgId: orgId.value, sectionId: form.sectionId, title: form.title.trim(), rationale: form.rationale.trim(), after: form.after,
      teams: form.teams, changeType: form.changeType, effectiveOn: form.effectiveOn, ...(decision ? { decisionId: decision.id } : {}),
    })
    await sopee.refresh()
    notify(`${r.ref} sent. Waiting on ${r.stages[0]?.label ?? 'approvers'}`)
    open.value = false
    await navigateTo(`/review/${r.ref}`)
  } catch (e) {
    error.value = apiError(e, 'Could not send the change. Try again.')
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(980px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <div class="sp-card-row">
          <DialogTitle class="text-[15px] font-semibold text-ink-1">Propose a change</DialogTitle>
          <DialogDescription class="text-[12px] text-ink-4">Edit a section of an SOP. It goes to the people your approval rules choose, and is published once they approve.</DialogDescription>
        </div>

        <form id="propose-form" class="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_290px] md:overflow-hidden" @submit.prevent="send">
          <div class="flex min-w-0 flex-col gap-4 p-5 md:overflow-y-auto">
            <div v-if="decision" class="flex gap-2.5 rounded-lg bg-surface-well p-3 ring-[0.5px] ring-line-soft">
              <MessageSquareQuote class="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <div class="min-w-0 text-[12.5px]">
                <p class="text-ink-4">From decision <span class="font-mono text-[11.5px]">{{ decision.ref }}</span> in {{ decision.channel }}</p>
                <p class="font-medium text-ink-1">{{ decision.summary }}</p>
              </div>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">SOP</p>
                <UiPicker
                  :model-value="form.documentId ? [form.documentId] : []" :options="docOptions" single variant="field" label="SOP" placeholder="Find an SOP"
                  empty-label="Choose an SOP" @update:model-value="(v) => v[0] && pickDocument(v[0])"
                />
              </div>
              <div>
                <p class="mb-1 text-[12px] font-medium text-ink-2" aria-hidden="true">Section</p>
                <UiPicker
                  :model-value="form.sectionId ? [form.sectionId] : []" :options="sectionOptions" single variant="field" label="Section" placeholder="Find a section"
                  :readonly="!doc" empty-label="Choose an SOP first" @update:model-value="(v) => v[0] && pickSection(v[0])"
                />
              </div>
            </div>

            <div>
              <div class="mb-1 flex items-baseline justify-between gap-2">
                <label for="p-after" class="text-[12px] font-medium text-ink-2">Section text</label>
                <button v-if="section && changes.length" type="button" class="text-[12px] text-ink-4 hover:text-ink-1" @click="form.after = section.body">Undo my edits</button>
              </div>
              <textarea
                id="p-after" v-model="form.after" rows="9" :disabled="!section" maxlength="50000"
                class="sp-field h-auto resize-y py-2 text-[13px]/5" :aria-invalid="tried && !!section && !changes.length"
              />
              <p class="mt-1 text-[11.5px] text-ink-4">Edit it to read the way it should after the change. Leave a blank line between paragraphs.</p>
            </div>

            <div v-if="changes.length" class="rounded-lg ring-[0.5px] ring-line-soft">
              <p class="sp-label border-b-[0.5px] border-line-soft px-3 py-2">What changes · {{ changes.length }}</p>
              <ul class="flex max-h-48 flex-col gap-2 overflow-y-auto p-3 text-[12.5px]/5">
                <li v-for="(c, i) in changes" :key="i" class="flex flex-col gap-1">
                  <p v-if="c.left" class="text-ink-3">
                    <span class="sr-only">Removed: </span>
                    <span v-for="(seg, k) in c.left" :key="k" :class="seg.changed && 'bg-diff-del-mark text-ink-2 line-through decoration-bad/60'">{{ seg.text }}</span>
                  </p>
                  <p v-if="c.right" class="text-ink-1">
                    <span class="sr-only">Added: </span>
                    <span v-for="(seg, k) in c.right" :key="k" :class="seg.changed && 'bg-diff-add-mark font-medium'">{{ seg.text }}</span>
                  </p>
                </li>
              </ul>
            </div>

            <div>
              <label for="p-title" class="mb-1 block text-[12px] font-medium text-ink-2">Title</label>
              <input id="p-title" v-model="form.title" class="sp-field" maxlength="140" placeholder="e.g. Refunds over $500 need a manager’s approval" :aria-invalid="tried && form.title.trim().length < 3">
            </div>
            <fieldset>
              <legend class="mb-1 text-[12px] font-medium text-ink-2">Kind of change</legend>
              <div class="grid gap-2 sm:grid-cols-2" role="radiogroup">
                <label
                  v-for="(t, key) in CHANGE_TYPES" :key="key"
                  class="flex cursor-pointer gap-2 rounded-lg p-2.5 ring-[0.5px] ring-line-field hover:bg-surface-hover has-[:checked]:bg-accent-soft has-[:checked]:ring-accent-line"
                  :class="tried && !form.changeType && '!ring-bad'"
                >
                  <input v-model="form.changeType" type="radio" name="p-type" :value="key" class="mt-0.5 accent-[var(--accent)]">
                  <span class="min-w-0">
                    <span class="block text-[13px] font-medium text-ink-1">{{ t.label }}</span>
                    <span class="block text-[11.5px]/4 text-ink-4">{{ t.hint }}</span>
                  </span>
                </label>
              </div>
            </fieldset>
            <div>
              <label for="p-why" class="mb-1 block text-[12px] font-medium text-ink-2">Why it’s changing</label>
              <textarea id="p-why" v-model="form.rationale" rows="3" maxlength="2000" class="sp-field h-auto resize-y py-2 text-[13px]/5" placeholder="What was decided, by whom, and where" :aria-invalid="tried && !form.rationale.trim()" />
            </div>
            <SopEffectiveDate id="p-effective" v-model="form.effectiveOn" />
            <div>
              <p class="mb-1 text-[12px] font-medium text-ink-2">Teams affected</p>
              <TeamPicker v-model="form.teams" :also="teamsInUse" />
            </div>
          </div>

          <!-- who will approve -->
          <aside class="flex flex-col gap-3 border-t-[0.5px] border-line-soft bg-surface-well/60 p-5 md:overflow-y-auto md:border-t-0 md:border-l-[0.5px]" aria-live="polite" aria-label="Who will approve">
            <p class="sp-label">Who will approve</p>
            <SopApprovalPreview :preview="preview" :effective-on="form.effectiveOn" :ownerless="!!doc && !doc.owner" />
          </aside>
        </form>

        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p v-if="error || (tried && problems.length)" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert">
            <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error || problems[0] }}
          </p>
          <DialogClose as-child><UiButton :disabled="sending">Cancel</UiButton></DialogClose>
          <UiButton variant="primary" type="submit" form="propose-form" :disabled="sending">{{ sending ? 'Sending…' : 'Send for approval' }}</UiButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
