<script setup lang="ts">
import { ChevronDown, Plus, TriangleAlert } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import {
  DEFAULT_SETTINGS, DOCUMENT_OWNER, newId, overlaps, renameTeamInPolicy, stepName, validate,
  type ApprovalPolicy, type ApprovalRule, type ApprovalSettings, type ApprovalStep, type ConditionField, type Directory,
} from '#shared/workflow'
import type { Member } from '#shared/types/sopee'
import type { PickerOption } from '~/components/ui/Picker.vue'
import type { RuleNote } from './RuleCard.vue'

/*
 * Edits the workspace's approval rules: an ordered list of "when … then ask …" rules, a default for
 * everything else, and settings that apply to every rule. The first rule that matches decides.
 */
interface DocOption { id: string; title: string; team?: string; ownerId?: string | null; version?: number }
const { policy, members, documents, teams, readonly = false, locked = false, saving = false, updatedAt = null, meId = null } = defineProps<{
  policy: ApprovalPolicy
  members: Member[]
  documents: DocOption[]
  teams: string[]
  readonly?: boolean
  /** The shared demo: edits can be tested but not saved, so the next visitor sees the same rules */
  locked?: boolean
  saving?: boolean
  updatedAt?: string | null
  meId?: string | null
}>()
const emit = defineEmits<{ save: [policy: ApprovalPolicy] }>()
const { shortDate } = useFormat()

// ── draft ─────────────────────────────────────────────────────────────────────────────────
const withSettings = (p: ApprovalPolicy): ApprovalPolicy => ({ ...p, settings: { ...DEFAULT_SETTINGS, ...p.settings } })
const clone = (p: ApprovalPolicy): ApprovalPolicy => JSON.parse(JSON.stringify(withSettings(p)))
const stepKey = (s: ApprovalStep) => [s.label.trim(), s.mode, s.approvers]
const canonical = (p: ApprovalPolicy) => JSON.stringify([
  p.rules.map((r) => [r.name.trim(), r.match, r.conditions.map((c) => [c.field, c.values]), r.steps.map(stepKey)]),
  p.fallback.map(stepKey),
  withSettings(p).settings,
])

const draft = ref<ApprovalPolicy>(clone(policy))
const settings = computed(() => draft.value.settings as ApprovalSettings)
const dirty = computed(() => canonical(draft.value) !== canonical(policy))
// Pick up saves (ours or another admin's) unless there are unsaved edits
watch(() => policy, (next, prev) => {
  if (canonical(draft.value) === canonical(prev)) draft.value = clone(next)
})
const discard = () => (draft.value = clone(policy))
// A department renamed while rules are being edited: rename its team here too, so saving doesn't undo it
const { teamRenamed } = useSopee()
watch(teamRenamed, (r) => r && (draft.value = renameTeamInPolicy(draft.value, r.from, r.to)))

onBeforeRouteLeave(() => !dirty.value || window.confirm('You have unsaved changes to your approval rules. Leave without saving?'))
const beforeUnload = (e: BeforeUnloadEvent) => dirty.value && e.preventDefault()
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

// ── people, options, checks ───────────────────────────────────────────────────────────────
const memberById = computed(() => new Map(members.map((m) => [m.id, m])))
const eligible = computed(() => new Set(members.filter((m) => m.access !== 'viewer').map((m) => m.id)))
const dir = computed<Directory>(() => ({
  nameOf: (id) => memberById.value.get(id)?.name,
  documentTitle: (id) => documents.find((d) => d.id === id)?.title,
  canApprove: eligible.value,
  admins: members.filter((m) => m.access === 'owner' || m.access === 'admin').map((m) => m.id),
}))
const people = computed<PickerOption[]>(() => {
  const opts: PickerOption[] = [
    { value: DOCUMENT_OWNER, label: 'SOP owner', hint: 'Whoever owns the SOP being changed', icon: 'owner' },
    ...members.filter((m) => m.access !== 'viewer').sort((a, b) => a.name.localeCompare(b.name))
      .map((m) => ({ value: m.id, label: m.name, hint: [m.role, m.team].filter(Boolean).join(' · '), initials: m.initials })),
  ]
  const known = new Set(opts.map((o) => o.value))
  const used = new Set([...draft.value.rules.flatMap((r) => r.steps), ...draft.value.fallback].flatMap((s) => s.approvers))
  for (const id of used) {
    if (known.has(id)) continue
    const m = memberById.value.get(id)
    opts.push({ value: id, label: m ? `${m.name} (viewer)` : 'Someone who left', initials: m?.initials, hidden: true })
  }
  return opts
})
const docOptions = computed<PickerOption[]>(() => {
  const opts: PickerOption[] = documents.map((d) => ({ value: d.id, label: d.title, hint: d.team }))
  const known = new Set(opts.map((o) => o.value))
  for (const c of draft.value.rules.flatMap((r) => r.conditions)) {
    if (c.field === 'document') for (const v of c.values) if (!known.has(v)) opts.push({ value: v, label: 'A deleted SOP', hidden: true })
  }
  return opts
})
const docTitle = (id: string) => documents.find((d) => d.id === id)?.title
const nameOf = (id: string) => people.value.find((o) => o.value === id)?.label

const issues = computed(() => validate(draft.value, { memberIds: eligible.value }))
const flaggedSteps = computed(() => issues.value.flatMap((i) => (i.stepId ? [i.stepId] : [])))
const flaggedConditions = computed(() => new Set(issues.value.flatMap((i) => (i.conditionId ? [i.conditionId] : []))))
const warnings = computed(() => overlaps(draft.value, dir.value))
const ruleLabel = (id: string) => {
  const i = draft.value.rules.findIndex((r) => r.id === id)
  const r = draft.value.rules[i]
  return r ? `rule ${i + 1}, “${r.name.trim() || suggestedRuleName(r, docTitle) || `Rule ${i + 1}`}”` : 'another rule'
}
function notesFor(ruleId: string): RuleNote[] {
  const notes: RuleNote[] = issues.value.filter((i) => i.ruleId === ruleId).map((i) => ({ tone: 'bad', text: i.message }))
  for (const w of warnings.value.filter((x) => x.ruleId === ruleId)) {
    if (w.kind === 'impossible') notes.push({ tone: 'warn', text: 'This rule can never match: a change has only one SOP, one source and one type, so these conditions can’t all be true. Switch AND to OR, or remove one.' })
    else if (w.kind === 'never') notes.push({ tone: 'warn', text: `This rule never applies: every change it matches also matches ${ruleLabel(w.otherId)}, which is checked first. Drag this rule above it.` })
    else notes.push({ tone: 'info', text: `Overlaps ${ruleLabel(w.otherId)}: ${w.example} only goes through that rule.` })
  }
  if (notes.some((n) => n.tone === 'info')) notes.push({ tone: 'info', text: 'A change that matches two rules gets only the higher rule’s approvers. If it needs both, add a rule above them that matches both.' })
  return notes
}

// ── editing ───────────────────────────────────────────────────────────────────────────────
const collapsed = ref(new Set<string>(policy.rules.length > 3 ? policy.rules.map((r) => r.id) : []))
const setCollapsed = (id: string, v: boolean) => {
  const next = new Set(collapsed.value)
  if (v) next.add(id)
  else next.delete(id)
  collapsed.value = next
}
const allCollapsed = computed(() => draft.value.rules.length > 0 && draft.value.rules.every((r) => collapsed.value.has(r.id)))
const toggleAll = () => (collapsed.value = new Set(allCollapsed.value ? [] : draft.value.rules.map((r) => r.id)))

function moveRule(from: number, to: number) {
  const [r] = draft.value.rules.splice(from, 1)
  draft.value.rules.splice(to, 0, r!)
}
const { item: dragItem, handle: dragHandle, dragging, over } = useDragSort('rules', moveRule)

const PRESETS: { label: string; hint: string; name: string; field: ConditionField; values?: string[] }[] = [
  { label: 'Changes for a team', hint: 'e.g. anything affecting Finance', name: '', field: 'team' },
  { label: 'Changes to specific SOPs', hint: 'e.g. the incident runbook', name: '', field: 'document' },
  { label: 'A kind of change', hint: 'e.g. policy changes, not wording fixes', name: '', field: 'change_type', values: ['policy'] },
  { label: 'Changes that mention certain words', hint: 'e.g. refund, contract, security', name: '', field: 'keyword' },
  { label: 'Changes from a particular place', hint: 'Slack, Teams, meetings or a person', name: '', field: 'source' },
  { label: 'Changes Sopee is unsure about', hint: 'Below a confidence you choose', name: 'Needs a closer look', field: 'confidence_below' },
]
async function focusRule(id: string) {
  await nextTick()
  const el = document.getElementById(`rule-name-${id}`) as HTMLInputElement | null
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el?.focus({ preventScroll: true })
}
function addRule(p: (typeof PRESETS)[number]) {
  const rule: ApprovalRule = {
    id: newId('rule'), name: p.name, match: 'all',
    conditions: [{ id: newId('cond'), field: p.field, values: p.values ?? (p.field === 'confidence_below' ? ['0.8'] : []) }],
    steps: [{ id: newId('step'), label: '', mode: 'all', approvers: [] }],
  }
  draft.value.rules.push(rule)
  focusRule(rule.id)
}
function duplicateRule(i: number) {
  const src = draft.value.rules[i]!
  const copy: ApprovalRule = JSON.parse(JSON.stringify(src))
  copy.id = newId('rule')
  copy.name = `${src.name.trim() || suggestedRuleName(src, docTitle) || `Rule ${i + 1}`} (copy)`.slice(0, 80)
  copy.conditions.forEach((c) => (c.id = newId('cond')))
  copy.steps.forEach((s) => (s.id = newId('step')))
  draft.value.rules.splice(i + 1, 0, copy)
  focusRule(copy.id)
}

function save() {
  if (!dirty.value || issues.value.length || saving) return
  // Blank names get the ones shown as placeholders, so approvers see "Sarah Kim" rather than "Step 1"
  const named = (steps: ApprovalStep[]) => steps.map((s) => ({ ...s, label: s.label.trim() || stepName(s.approvers, s.mode, nameOf).slice(0, 80) }))
  draft.value = {
    ...draft.value,
    rules: draft.value.rules.map((r) => ({ ...r, name: r.name.trim() || suggestedRuleName(r, docTitle), steps: named(r.steps) })),
    fallback: named(draft.value.fallback),
  }
  emit('save', clone(draft.value))
}

const matched = ref<string | null | undefined>(undefined)
</script>

<template>
  <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
    <div class="min-w-0">
      <div v-if="updatedAt || draft.rules.length > 1" class="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-3">
        <p class="text-[12.5px] text-ink-4">{{ updatedAt ? `Last changed ${shortDate(updatedAt)}` : '' }}</p>
        <button v-if="draft.rules.length > 1" type="button" class="rounded-[6px] px-1 text-[13px] font-medium text-ink-3 hover:text-ink-1" @click="toggleAll">{{ allCollapsed ? 'Expand all' : 'Collapse all' }}</button>
      </div>

      <p v-if="readonly" class="mb-3 rounded-lg bg-surface-well px-3 py-2 text-[13px] text-ink-3 ring-[0.5px] ring-line-soft">Only owners and admins can change approval rules. You can still test how a change would be routed.</p>
      <p v-else-if="locked" class="mb-3 rounded-lg bg-surface-well px-3 py-2 text-[13px] text-ink-3 ring-[0.5px] ring-line-soft">In this shared demo the approval rules stay as they are for the next visitor. Change them here to see the effect in Test a change; nothing is saved.</p>

      <!-- rules -->
      <ol class="flex flex-col">
        <template v-for="(r, i) in draft.rules" :key="r.id">
          <li v-if="i > 0" class="py-2 pl-[26px] text-[11px] font-medium tracking-[0.08em] text-ink-4 uppercase" aria-hidden="true">Otherwise, if</li>
          <li
            v-bind="readonly ? {} : dragItem(i)" class="rounded-[12px] transition-[box-shadow,opacity]"
            :class="[over === i && dragging !== i && 'shadow-[0_0_0_2px_var(--accent)]', dragging === i && 'opacity-40']"
          >
            <SettingsRuleCard
              v-model="draft.rules[i]!" :collapsed="collapsed.has(r.id)" :index="i" :count="draft.rules.length"
              :people="people" :teams="teams" :docs="docOptions" :readonly="readonly" :matched="matched === r.id"
              :notes="notesFor(r.id)" :flagged-steps="flaggedSteps" :flagged-conditions="flaggedConditions" :handle="dragHandle(i, draft.rules.length)"
              @update:collapsed="(v: boolean) => setCollapsed(r.id, v)" @move="(by) => moveRule(i, i + by)" @duplicate="duplicateRule(i)" @remove="draft.rules.splice(i, 1)"
            />
          </li>
        </template>
      </ol>

      <div v-if="!draft.rules.length" class="rounded-xl border border-dashed border-line-strong px-5 py-6 text-center">
        <p class="text-[14px] font-medium text-ink-1">No rules yet</p>
        <p class="mt-0.5 text-[13px] text-ink-4">Every change goes to the default below. Add a rule to send some changes to different people, like Finance changes to your finance lead.</p>
      </div>

      <DropdownMenuRoot v-if="!readonly">
        <DropdownMenuTrigger class="sp-btn mt-3">
          <Plus aria-hidden="true" /> Add a rule <ChevronDown class="size-3.5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="start" :side-offset="6" class="z-50 w-72 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
            <DropdownMenuItem v-for="p in PRESETS" :key="p.field" class="flex cursor-default flex-col items-start rounded-md px-2 py-1.5 outline-none data-[highlighted]:bg-surface-hover" @select="addRule(p)">
              <span class="text-[13px] text-ink-1">{{ p.label }}</span>
              <span class="text-[12px] text-ink-4">{{ p.hint }}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>

      <!-- default -->
      <p class="pt-5 pb-2 pl-[26px] text-[11px] font-medium tracking-[0.08em] text-ink-4 uppercase" aria-hidden="true">{{ draft.rules.length ? 'If no rule matches' : 'For every change' }}</p>
      <UiCard as="article" class="min-w-0 transition-shadow" :class="matched === null && '!shadow-[0_0_0_1.5px_var(--accent)]'" aria-label="Default">
        <header class="sp-card-row flex items-center gap-2">
          <h3 class="min-w-0 flex-1 text-[15px] font-semibold text-ink-1">Default</h3>
          <UiPill v-if="matched === null" tone="accent">Matches the test</UiPill>
        </header>
        <div class="grid gap-4 p-4 sm:grid-cols-[72px_minmax(0,1fr)]">
          <p class="sp-label pt-3">Ask</p>
          <div class="min-w-0">
            <SettingsRuleSteps v-model="draft.fallback" scope="default" :people="people" :readonly="readonly" :flagged="flaggedSteps" />
          </div>
        </div>
        <ul v-if="issues.some((x) => !x.ruleId)" class="sp-card-foot flex flex-col gap-1">
          <li v-for="(x, n) in issues.filter((x) => !x.ruleId)" :key="n" class="flex items-start gap-1.5 text-[12.5px] text-bad">
            <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ x.message }}
          </li>
        </ul>
      </UiCard>

      <!-- settings for every rule -->
      <UiCard class="mt-5">
        <UiCardHeader title="How approvals run" subtitle="These apply to every rule above" />
        <dl class="divide-y-[0.5px] divide-line-soft">
          <div class="grid gap-2 px-4 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <dt class="text-[13.5px] font-medium text-ink-1">Approving your own change</dt>
            <dd>
              <UiPicker
                v-if="!readonly" :model-value="[draft.settings!.selfApproval]" single variant="field" class="max-w-[260px]" label="Approving your own change"
                :options="[{ value: 'block', label: 'Not allowed (recommended)' }, { value: 'allow', label: 'Allowed' }]"
                @update:model-value="(v) => (draft.settings!.selfApproval = v[0] as 'block' | 'allow')"
              />
              <p v-else class="text-[13.5px] text-ink-1">{{ settings.selfApproval === 'block' ? 'Not allowed' : 'Allowed' }}</p>
              <p class="mt-1 text-[12.5px]/5 text-ink-4">{{ settings.selfApproval === 'block' ? 'Whoever proposes a change is left out of its approval steps, and can’t approve it as an admin either.' : 'The proposer can approve their own change if a rule asks them.' }}</p>
            </dd>
          </div>
          <div class="grid gap-2 px-4 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <dt class="text-[13.5px] font-medium text-ink-1">A step with nobody to approve</dt>
            <dd>
              <UiPicker
                v-if="!readonly" :model-value="[draft.settings!.emptyStep]" single variant="field" class="max-w-[260px]" label="A step with nobody to approve"
                :options="[{ value: 'admins', label: 'Ask an admin instead' }, { value: 'skip', label: 'Skip the step' }]"
                @update:model-value="(v) => (draft.settings!.emptyStep = v[0] as 'admins' | 'skip')"
              />
              <p v-else class="text-[13.5px] text-ink-1">{{ settings.emptyStep === 'admins' ? 'Ask an admin instead' : 'Skip the step' }}</p>
              <p class="mt-1 text-[12.5px]/5 text-ink-4">When everyone on a step has left, is a viewer, or proposed the change, or the SOP has no owner. {{ settings.emptyStep === 'admins' ? 'Any one owner or admin can approve that step.' : 'The change moves on without that step.' }}</p>
            </dd>
          </div>
          <div class="grid gap-1 px-4 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <dt class="text-[13.5px] font-medium text-ink-1">Changes already waiting</dt>
            <dd class="text-[13px]/5 text-ink-3">Keep the approvers they were sent to. Saving these rules only affects changes proposed from now on.</dd>
          </div>
          <div class="grid gap-1 px-4 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <dt class="text-[13.5px] font-medium text-ink-1">When someone asks for changes</dt>
            <dd class="text-[13px]/5 text-ink-3">It goes back to be edited. Once the text is updated, it returns to whoever asked, and continues from there.</dd>
          </div>
          <div class="grid gap-1 px-4 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <dt class="text-[13.5px] font-medium text-ink-1">When someone rejects it</dt>
            <dd class="text-[13px]/5 text-ink-3">The change is closed and the SOP stays as it is.</dd>
          </div>
          <div class="grid gap-1 px-4 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <dt class="text-[13.5px] font-medium text-ink-1">After the last approval</dt>
            <dd class="text-[13px]/5 text-ink-3">Sopee publishes it as a new version of the SOP. SOPs linked to another tool are marked to publish there too.</dd>
          </div>
        </dl>
      </UiCard>

      <!-- save bar -->
      <div v-if="dirty && !readonly" class="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-surface-card py-2.5 pr-2.5 pl-4 shadow-pop ring-[0.5px] ring-line-card" role="region" aria-label="Unsaved changes">
        <p class="flex-1 text-[13.5px]" :class="!locked && issues.length ? 'text-bad' : 'text-ink-2'">
          <template v-if="locked">Edits here are only for testing. The shared demo keeps its rules.</template>
          <template v-else-if="issues.length">{{ issues.length }} {{ issues.length === 1 ? 'thing needs' : 'things need' }} fixing before you can save</template>
          <template v-else>Unsaved changes. Changes already waiting keep their approvers.</template>
        </p>
        <UiButton :disabled="saving" @click="discard">{{ locked ? 'Put the rules back' : 'Discard changes' }}</UiButton>
        <UiButton v-if="!locked" variant="primary" :disabled="saving || !!issues.length" @click="save">{{ saving ? 'Saving…' : 'Save rules' }}</UiButton>
      </div>
    </div>

    <aside class="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-88px)] lg:overflow-y-auto lg:rounded-[12px]">
      <SettingsRuleTest v-model:matched="matched" :policy="draft" :members="members" :documents="documents" :teams="teams" :dir="dir" :me-id="meId" />
    </aside>
  </div>
</template>
