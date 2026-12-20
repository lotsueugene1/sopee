<script setup lang="ts">
import { PhFlask } from '@phosphor-icons/vue'
import { CircleCheck, CircleDashed, CircleMinus, TriangleAlert } from 'lucide-vue-next'
import { CHANGE_TYPES, SOURCES, explain, type ApprovalPolicy, type ChangeSource, type ChangeType, type Directory } from '#shared/workflow'
import type { Member } from '#shared/types/sopee'

/*
 * "Test a change": describe a change and see, rule by rule, why it does or doesn't apply, and who
 * would be asked. Runs the same routing the server runs, against the unsaved rules on the page.
 */
interface DocOption { id: string; title: string; team?: string; ownerId?: string | null; version?: number }
const matched = defineModel<string | null | undefined>('matched')
const { policy, members, documents, teams, dir, meId = null } = defineProps<{
  policy: ApprovalPolicy
  members: Member[]
  documents: DocOption[]
  /** Team names in use, offered alongside the departments */
  teams: string[]
  dir: Directory
  meId?: string | null
}>()

const test = reactive({ documentId: '', teams: [] as string[], source: 'slack' as ChangeSource, changeType: '' as ChangeType | '', text: '', confidence: 0.9, proposerId: '' })
watch(() => meId, (id) => !test.proposerId && id && (test.proposerId = id), { immediate: true })
watch(() => documents, (docs) => {
  if (test.documentId && docs.some((d) => d.id === test.documentId)) return
  const d = docs[0]
  test.documentId = d?.id ?? ''
  test.teams = d?.team ? [d.team] : []
}, { immediate: true })
function pickDoc(id: string) {
  const prev = documents.find((d) => d.id === test.documentId)
  const next = documents.find((d) => d.id === id)
  // Follow the SOP's team unless the teams were changed by hand
  if (!test.teams.length || (test.teams.length === 1 && test.teams[0] === prev?.team)) test.teams = next?.team ? [next.team] : []
  test.documentId = id
}

const memberById = computed(() => new Map(members.map((m) => [m.id, m])))
const doc = computed(() => documents.find((d) => d.id === test.documentId))
const result = computed(() => {
  if (!doc.value) return null
  return explain(policy, {
    documentId: doc.value.id, documentOwnerId: doc.value.ownerId ?? null, impactedTeams: test.teams, text: test.text,
    confidence: test.source === 'person' ? 1 : test.confidence, source: test.source, changeType: test.changeType || null, proposerId: test.proposerId || null,
  }, dir)
})
watchEffect(() => (matched.value = result.value ? result.value.rule?.id ?? null : undefined))

const docTitle = (id: string) => documents.find((d) => d.id === id)?.title
const ruleTitle = (id: string | null) => {
  if (!id) return 'Default'
  const i = policy.rules.findIndex((r) => r.id === id)
  const r = policy.rules[i]!
  return `${i + 1}. ${r.name.trim() || suggestedRuleName(r, docTitle) || `Rule ${i + 1}`}`
}
const context = computed(() => [doc.value?.title, test.teams.join(', ') || 'No teams', SOURCES[test.source], test.changeType && CHANGE_TYPES[test.changeType].label].filter(Boolean).join(' · '))
const STATUS = {
  matched: { label: 'Matched', icon: CircleCheck, cls: 'text-accent' },
  skipped: { label: 'Skipped', icon: CircleMinus, cls: 'text-ink-4' },
  not_checked: { label: 'Not checked', icon: CircleDashed, cls: 'text-ink-5' },
} as const
const docOptions = computed(() => documents.map((d) => ({ value: d.id, label: d.title })))
const SOURCE_OPTIONS = Object.entries(SOURCES).map(([value, label]) => ({ value, label }))
const proposerOptions = computed(() => members.filter((m) => m.access !== 'viewer').sort((a, b) => a.name.localeCompare(b.name))
  .map((m) => ({ value: m.id, label: m.name, hint: m.id === meId ? 'You' : undefined, initials: initials(m.name) })))
const CONFIDENCE_OPTIONS = [0.5, 0.6, 0.7, 0.8, 0.9, 0.95].map((v) => ({ value: String(v), label: `${Math.round(v * 100)}%` }))
</script>

<template>
  <UiTray title="Test a change" meta="against the rules on this page" :icon="PhFlask">
    <div v-if="!documents.length" class="p-4 text-[13px] text-ink-4">Add an SOP to test how changes to it are routed.</div>
    <template v-else>
      <form class="grid gap-3 p-4" @submit.prevent>
        <div>
          <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">SOP being changed</p>
          <UiPicker
            :model-value="[test.documentId]" :options="docOptions" single variant="field" label="SOP being changed" placeholder="Find an SOP"
            describedby="test-doc-owner" @update:model-value="(v) => pickDoc(v[0]!)"
          />
          <p id="test-doc-owner" class="mt-1 text-[12px] text-ink-4">Owner: {{ doc?.ownerId ? memberById.get(doc.ownerId)?.name ?? 'someone who left' : 'nobody' }}</p>
        </div>
        <div>
          <p class="mb-1 text-[12.5px] font-medium text-ink-2">Teams affected</p>
          <TeamPicker v-model="test.teams" :also="teams" choose-only />
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">Kind of change</p>
            <UiPicker
              :model-value="test.changeType ? [test.changeType] : []" :options="CHANGE_TYPE_OPTIONS" single variant="field" label="Kind of change"
              none-label="Not set" empty-label="Not set" @update:model-value="(v) => (test.changeType = (v[0] ?? '') as ChangeType | '')"
            />
          </div>
          <div>
            <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">Comes from</p>
            <UiPicker :model-value="[test.source]" :options="SOURCE_OPTIONS" single variant="field" label="Comes from" @update:model-value="(v) => (test.source = v[0] as ChangeSource)" />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">Proposed by</p>
            <UiPicker
              :model-value="test.proposerId ? [test.proposerId] : []" :options="proposerOptions" single variant="field" label="Proposed by"
              none-label="Sopee, automatically" empty-label="Sopee, automatically" placeholder="Find a person" @update:model-value="(v) => (test.proposerId = v[0] ?? '')"
            />
          </div>
          <div v-if="test.source !== 'person'">
            <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">Sopee’s confidence</p>
            <UiPicker :model-value="[String(test.confidence)]" :options="CONFIDENCE_OPTIONS" single variant="field" label="Sopee’s confidence" @update:model-value="(v) => (test.confidence = Number(v[0]))" />
          </div>
        </div>
        <div>
          <label for="test-text" class="mb-1 block text-[12.5px] font-medium text-ink-2">What the change says <span class="font-normal text-ink-4">(optional)</span></label>
          <input id="test-text" v-model="test.text" class="sp-field" placeholder="e.g. Refunds over $500 need a manager">
        </div>
      </form>

      <div v-if="result" class="border-t-[0.5px] border-line-soft p-4" aria-live="polite">
        <p class="sp-label">Rule evaluation</p>
        <p class="mt-1 text-[12.5px] text-ink-4">{{ context }}</p>
        <ol class="mt-2.5 flex flex-col gap-2.5">
          <li v-for="c in result.checks" :key="c.ruleId ?? 'default'" class="flex gap-2">
            <component :is="STATUS[c.status].icon" class="mt-0.5 size-4 shrink-0" :class="STATUS[c.status].cls" aria-hidden="true" />
            <div class="min-w-0 text-[13px]/5">
              <p class="truncate font-medium" :class="c.status === 'not_checked' ? 'text-ink-4' : 'text-ink-1'">{{ ruleTitle(c.ruleId) }}</p>
              <p :class="c.status === 'matched' ? 'text-ink-2' : 'text-ink-4'">
                <span class="font-medium" :class="STATUS[c.status].cls">{{ c.ruleId ? STATUS[c.status].label : c.status === 'matched' ? 'Used' : 'Not used' }}</span> · {{ c.reason }}
              </p>
            </div>
          </li>
        </ol>

        <p class="sp-label mt-5">Approval route</p>
        <ol v-if="result.stages.length" class="mt-2.5 flex flex-col gap-2.5">
          <li v-for="(s, n) in result.stages" :key="s.stepId" class="flex gap-2">
            <span class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface-card text-[11px] font-semibold text-ink-3 ring-[0.5px] ring-line-card">{{ n + 1 }}</span>
            <div class="min-w-0 text-[13px]/5">
              <p class="font-medium text-ink-1">{{ s.label }}<span v-if="s.approvers.length > 1" class="font-normal text-ink-4"> · {{ s.mode === 'any' ? 'any one' : 'all' }}</span></p>
              <div class="mt-1 flex flex-wrap gap-1">
                <span v-for="a in s.approvers" :key="a" class="inline-flex items-center gap-1.5 rounded-full bg-surface-chip py-0.5 pr-2 pl-0.5 text-[12.5px] text-ink-1">
                  <UiAvatar :initials="memberById.get(a)?.initials ?? '?'" :size="18" /> {{ memberById.get(a)?.name ?? 'Unknown' }}
                </span>
              </div>
              <p v-if="s.note" class="mt-1 text-[12px]/4 text-ink-4">{{ s.note }}.</p>
            </div>
          </li>
          <li class="flex items-center gap-2 text-[13px] text-ink-3">
            <span class="grid size-5 shrink-0 place-items-center rounded-full bg-ok-soft text-ok"><CircleCheck class="size-3.5" aria-hidden="true" /></span>
            Published as a new version, named for the day it’s published
          </li>
        </ol>
        <p v-else class="mt-2 flex items-start gap-1.5 text-[13px] text-warn">
          <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> Nobody would be asked, so this change couldn’t be sent. Add an approver, or let admins step in below.
        </p>
      </div>
    </template>
  </UiTray>
</template>
