<script setup lang="ts">
import { PhArrowsClockwise, PhCheckCircle, PhFileMagnifyingGlass, PhPencilSimple, PhWarningCircle } from '@phosphor-icons/vue'
import type { ChangeType } from '#shared/workflow'
import { changeSources, needsConfirmation, readyToDraft, type ImpactSection } from '#shared/decisions'
import type { Decision, Revision } from '#shared/types/sopee'

/**
 * Which SOP sections a decision changes, drafts of their new text, and the change request that
 * sends them for approval: one change on its own, several as one request that publishes together.
 */
const { decision } = defineProps<{ decision: Decision }>()
const sopee = useSopee()
const { timeAgo } = useFormat()
const { notify } = useToast()

interface Item {
  section: ImpactSection
  include: boolean
  state: 'idle' | 'drafting' | 'ready' | 'unchanged' | 'failed'
  before: string
  after: string
  error: string | null
  editing: boolean
}

const impact = computed(() => decision.impact)
const items = ref<Item[]>([])
// Only a new analysis resets the list: a workspace reload must not throw away drafts being edited
watch(() => impact.value?.analyzedAt, () => {
  items.value = (impact.value?.sections ?? []).map((section) => ({ section, include: section.confidence >= 0.5, state: 'idle', before: '', after: '', error: null, editing: false }))
}, { immediate: true })

const existing = computed(() => sopee.revisions.value.filter((r) => r.decisionId === decision.id && r.status !== 'rejected' && r.status !== 'stale'))
const existingSet = computed(() => sopee.changeSets.value.find((c) => c.decisionId === decision.id && c.status !== 'rejected' && c.status !== 'stale') ?? null)
const blocked = computed(() => {
  if (decision.kind !== 'decision') return `${decision.kind === 'proposal' ? 'A proposal' : 'A suggestion'} doesn’t change the SOPs yet. Once someone decides it, Sopee finds what it changes.`
  if (needsConfirmation(decision)) return 'Confirm the decision first: the person who made it isn’t allowed to under the decision authority rules.'
  if (decision.status === 'dismissed') return 'This decision was dismissed.'
  if (!readyToDraft(decision)) return 'This decision can’t be drafted from yet.'
  return null
})
const canRun = computed(() => sopee.canEdit.value && !blocked.value && !existing.value.length)

const approving = ref(false)
async function approve(r: Revision) {
  approving.value = true
  const res = await sopee.act(r.id, 'approve')
  approving.value = false
  notify(res.error ?? (res.status === 'published' ? (r.changeSetId ? 'Published all the changes together' : `Published ${r.ref}`) : res.status === 'stale' ? 'Not published: a document changed since this was drafted' : 'Approved. Waiting on the other approvers'))
}

const analyzing = ref(false)
const analyzeError = ref<string | null>(null)
async function analyze() {
  analyzing.value = true
  analyzeError.value = null
  const r = await sopee.analyzeImpact(decision.id)
  analyzing.value = false
  if (r.error) analyzeError.value = r.error
}

const included = computed(() => items.value.filter((i) => i.include))
const ready = computed(() => included.value.filter((i) => i.state === 'ready'))
const drafting = computed(() => items.value.some((i) => i.state === 'drafting'))

async function draftOne(item: Item) {
  item.state = 'drafting'
  item.error = null
  const r = await sopee.draftForDecision(decision.id, item.section.sectionId, item.section.change)
  if (r.error || !r.data) {
    item.state = 'failed'
    item.error = r.error ?? 'Could not draft this section.'
    return
  }
  item.before = r.data.before
  item.after = r.data.after
  item.state = r.data.unchanged ? 'unchanged' : 'ready'
}
/** Drafts every included section, a few at a time */
async function draftAll() {
  const queue = included.value.filter((i) => i.state === 'idle' || i.state === 'failed')
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await draftOne(item)
  })
  await Promise.all(workers)
}

// The change request
const title = ref('')
const rationale = ref('')
const changeType = ref<ChangeType>('procedure')
const effectiveOn = ref<string | null>(null)
watch(() => decision.id, () => {
  title.value = decision.summary.length > 140 ? `${decision.summary.slice(0, 137).trimEnd()}…` : decision.summary
  rationale.value = [decision.rationale, `From ${decision.ref}${decision.decidedBy ? `, decided by ${decision.decidedBy.name}` : ''}.`].filter(Boolean).join(' ')
  changeType.value = decision.changeType ?? 'procedure'
  effectiveOn.value = decision.effectiveOn
}, { immediate: true })

const creating = ref(false)
const createError = ref<string | null>(null)
async function create() {
  createError.value = null
  if (ready.value.some((i) => !i.after.trim() || i.after.trim() === i.before.trim())) {
    createError.value = 'Each change must change its section’s text.'
    return
  }
  creating.value = true
  const base = { decisionId: decision.id, title: title.value.trim(), rationale: rationale.value.trim(), changeType: changeType.value, effectiveOn: effectiveOn.value, teams: decision.impactedTeams }
  let made: string | null = null
  if (ready.value.length === 1) {
    const item = ready.value[0]!
    try {
      const r = await api<{ ref: string }>('/api/revisions', { orgId: sopee.orgId.value, ...base, sectionId: item.section.sectionId, after: item.after, expectBefore: item.before })
      made = r.ref
      await sopee.refresh()
    } catch (e) {
      createError.value = apiError(e, 'Could not create the change request.')
    }
  } else {
    const r = await sopee.createChangeSet({ ...base, items: ready.value.map((i) => ({ sectionId: i.section.sectionId, after: i.after, expectBefore: i.before })) })
    if (r.error) createError.value = r.error
    else made = r.data!.ref
  }
  creating.value = false
  if (made) {
    notify(`Created ${made}. It’s with the approvers now`)
    await navigateTo(`/review/${made}`)
  }
}
const pct = (n: number) => `${Math.round(n * 100)}%`
const sourcesOf = (sectionId: string | null) => changeSources(decision, sectionId)
</script>

<template>
  <UiTray title="SOPs this changes" :icon="PhFileMagnifyingGlass" :meta="impact ? `${impact.sections.length} of ${impact.searched} sections read · ${timeAgo(impact.analyzedAt)}` : undefined">
    <template #actions>
      <UiButton v-if="impact && canRun" size="sm" variant="ghost" :disabled="analyzing || drafting || creating" @click="analyze"><PhArrowsClockwise aria-hidden="true" /> {{ analyzing ? 'Reading…' : 'Analyze again' }}</UiButton>
    </template>

    <!-- Already sent for approval -->
    <div v-if="existing.length" class="flex flex-col gap-3 p-3.5">
      <p class="flex items-center gap-2 text-[13px]/5 text-ink-2">
        <PhCheckCircle :size="16" weight="fill" class="text-ok" aria-hidden="true" />
        <span v-if="existingSet">Sent for approval as <NuxtLink :to="`/review/${existingSet.ref}`" class="font-mono text-[12px] font-medium text-ink-1 hover:underline">{{ existingSet.ref }}</NuxtLink>, {{ existing.length }} documents changing together.</span>
        <span v-else>Sent for approval as <template v-for="(r, i) in existing" :key="r.id"><NuxtLink :to="`/review/${r.ref}`" class="font-mono text-[12px] font-medium text-ink-1 hover:underline">{{ r.ref }}</NuxtLink>{{ i < existing.length - 1 ? ', ' : '' }}</template>.</span>
      </p>
      <ReviewChangeCard v-for="r in existing" :key="r.id" :revision="r" :sources="sourcesOf(r.sectionId)" :busy="approving" nested @approve="approve" />
    </div>

    <p v-else-if="blocked" class="m-3.5 rounded-[8px] bg-surface-well px-3 py-2.5 text-[12.5px]/[18px] text-pretty text-ink-3">{{ blocked }}</p>

    <!-- Not analyzed yet -->
    <div v-else-if="!impact" class="flex flex-col items-start gap-2.5 p-3.5">
      <p class="text-[13px]/5 text-pretty text-ink-3">Sopee searches the library for sections this decision makes wrong or incomplete, says why, and drafts the new text for you to check.</p>
      <UiButton v-if="sopee.canEdit.value" variant="primary" size="sm" :disabled="analyzing" @click="analyze">
        <PhFileMagnifyingGlass weight="fill" aria-hidden="true" /> {{ analyzing ? 'Searching the library…' : 'Find affected SOPs' }}
      </UiButton>
      <p v-else class="text-[12.5px] text-ink-4">Editors can run impact analysis.</p>
      <p v-if="analyzeError" class="text-[12.5px]/5 text-bad" role="alert">{{ analyzeError }}</p>
    </div>

    <!-- The analysis -->
    <div v-else class="flex flex-col">
      <p v-if="analyzeError" class="mx-3.5 mt-3 text-[12.5px]/5 text-bad" role="alert">{{ analyzeError }}</p>
      <p v-if="!items.length" class="m-3.5 rounded-[8px] bg-surface-well px-3 py-2.5 text-[12.5px]/[18px] text-ink-3">No SOP section needs to change for this decision.<template v-if="impact.note"> {{ impact.note }}</template></p>

      <ul v-else class="flex flex-col divide-y-[0.5px] divide-line">
        <li v-for="item in items" :key="item.section.sectionId" class="flex flex-col gap-2 px-3.5 py-3">
          <label class="flex items-start gap-2.5">
            <input v-model="item.include" type="checkbox" class="mt-[3px] size-3.5 accent-[var(--accent)]" :disabled="!canRun || creating" :aria-label="`Include ${item.section.documentNumber} section ${item.section.number}`">
            <span class="min-w-0 flex-1">
              <span class="flex flex-wrap items-baseline gap-x-2">
                <NuxtLink :to="`/library/${item.section.documentId}#s-${item.section.number}`" class="text-[13px]/5 font-medium text-ink-1 hover:underline" @click.stop>{{ item.section.documentNumber }} §{{ item.section.number }} {{ item.section.heading }}</NuxtLink>
                <span class="text-[12px] text-ink-4">{{ item.section.documentTitle }}</span>
                <span class="ml-auto font-mono text-[11.5px] tabular-nums" :class="item.section.confidence < 0.6 ? 'text-warn' : 'text-ink-4'" :title="`${pct(item.section.confidence)} sure this section has to change`">{{ pct(item.section.confidence) }}</span>
              </span>
              <span class="mt-0.5 block text-[12.5px]/[18px] text-pretty text-ink-3">{{ item.section.reason }}</span>
              <span class="mt-0.5 block text-[12.5px]/[18px] text-pretty text-ink-2"><span class="text-ink-4">Change: </span>{{ item.section.change }}</span>
            </span>
          </label>
          <DecisionSourceChips :change="item.section.sectionId" :message-ids="sourcesOf(item.section.sectionId)" class="ml-6 self-start" />

          <div v-if="item.include && item.state !== 'idle'" class="ml-6 flex flex-col gap-1.5" aria-live="polite">
            <p v-if="item.state === 'drafting'" class="text-[12.5px] text-ink-4">Drafting the new text…</p>
            <p v-else-if="item.state === 'failed'" class="flex items-center gap-2 text-[12.5px]/5 text-bad">
              <PhWarningCircle :size="14" weight="fill" aria-hidden="true" /> {{ item.error }}
              <UiButton size="sm" variant="ghost" @click="draftOne(item)">Try again</UiButton>
            </p>
            <p v-else-if="item.state === 'unchanged'" class="text-[12.5px] text-ink-4">The draft left this section as it is, so it’s not included. Edit it by hand from the library if it does need a change.</p>
            <template v-else>
              <div v-if="item.editing" class="sp-scroll max-h-96 rounded-lg bg-surface-card ring-[0.5px] ring-line-field">
                <LazyLibraryEditor :markdown="item.after" compact autofocus @change="item.after = $event" />
              </div>
              <UiDiff v-else :before="item.before" :after="item.after" class="max-h-72" :label="`Changes to ${item.section.documentNumber} section ${item.section.number}`" />
              <UiButton size="sm" variant="ghost" class="self-start" :disabled="creating" @click="item.editing = !item.editing">
                <PhPencilSimple aria-hidden="true" /> {{ item.editing ? 'Show changes' : 'Edit text' }}
              </UiButton>
            </template>
          </div>
        </li>
      </ul>
      <p v-if="items.length && impact.note" class="mx-3.5 mb-1 rounded-[8px] bg-surface-well px-3 py-2 text-[12.5px]/[18px] text-ink-3"><span class="font-medium text-ink-2">Worth checking: </span>{{ impact.note }}</p>

      <!-- Send for approval -->
      <div v-if="canRun && items.length" class="flex flex-col gap-3 border-t-[0.5px] border-line bg-surface-foot px-3.5 py-3">
        <div v-if="!ready.length" class="flex flex-wrap items-center gap-2">
          <UiButton variant="primary" size="sm" :disabled="!included.length || drafting" @click="draftAll">{{ drafting ? 'Drafting…' : `Draft ${included.length || ''} ${included.length === 1 ? 'change' : 'changes'}` }}</UiButton>
          <span class="text-[12px] text-ink-4">Nothing is created until you send it for approval.</span>
        </div>
        <template v-else>
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label for="cr-title" class="mb-1 block text-[12.5px] font-medium text-ink-2">Title</label>
              <input id="cr-title" v-model="title" class="sp-field" maxlength="140">
            </div>
            <div class="sm:col-span-2">
              <label for="cr-why" class="mb-1 block text-[12.5px] font-medium text-ink-2">Why</label>
              <textarea id="cr-why" v-model="rationale" class="sp-field min-h-16" maxlength="2000" />
            </div>
            <div>
              <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">Kind of change</p>
              <UiPicker :model-value="[changeType]" :options="CHANGE_TYPE_OPTIONS" single variant="field" label="Kind of change" @update:model-value="(v) => (changeType = v[0] as ChangeType)" />
            </div>
            <SopEffectiveDate id="cr-effective" v-model="effectiveOn" />
          </div>
          <p v-if="createError" class="text-[12.5px]/5 text-bad" role="alert">{{ createError }}</p>
          <div class="flex flex-wrap items-center gap-2">
            <UiButton variant="primary" size="sm" :disabled="creating || drafting || title.trim().length < 3" @click="create">
              {{ creating ? 'Sending…' : ready.length === 1 ? 'Create change request' : `Create change request for ${ready.length} sections` }}
            </UiButton>
            <UiButton v-if="included.some((i) => i.state === 'idle' || i.state === 'failed')" size="sm" :disabled="drafting" @click="draftAll">Draft the rest</UiButton>
            <span class="text-[12px] text-pretty text-ink-4">{{ ready.length > 1 ? 'Each goes to its document’s approvers; they publish together once all are approved.' : 'Goes to the document’s approvers.' }}</span>
          </div>
        </template>
      </div>
    </div>
  </UiTray>
</template>
