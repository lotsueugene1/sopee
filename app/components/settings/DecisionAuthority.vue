<script setup lang="ts">
import { PhCheckCircle, PhPlus, PhQuestion, PhTrash, PhWarningCircle } from '@phosphor-icons/vue'
import { DEFAULT_AUTHORITY_RULES, checkAuthority, describeScope, describeWho, renameTeamInRules, validateAuthority, type AuthorityRule, type MemberRole } from '#shared/authority'
import { CHANGE_TYPES, type ChangeType } from '#shared/workflow'
import type { PickerOption } from '~/components/ui/Picker.vue'
import { ACCESS_LABEL } from '~/utils/workspace-map'

/*
 * Who may make which decisions. Sopee's AI says what was decided and by whom; these rules then
 * say, the same way every time, whether that person was allowed to. Anything outside them waits
 * for an owner, an admin or someone the rules allow to confirm it.
 */
const sopee = useSopee()
const { notify } = useToast()
const { timeAgo } = useFormat()
const readonly = computed(() => !sopee.isAdmin.value)
// The shared demo keeps its rules for the next visitor; edits here can still be tried in Try it
const locked = computed(() => sopee.org.value.locked)

const clone = (rules: AuthorityRule[]) => JSON.parse(JSON.stringify(rules)) as AuthorityRule[]
const rules = ref<AuthorityRule[]>(clone(sopee.authorityRules.value))
watch(() => sopee.authorityUpdatedAt.value, () => (rules.value = clone(sopee.authorityRules.value)))
// A department rename renames the team in the saved rules; do the same to the copy being edited
watch(sopee.teamRenamed, (r) => r && (rules.value = renameTeamInRules(rules.value, r.from, r.to)))
const dirty = computed(() => JSON.stringify(rules.value) !== JSON.stringify(sopee.authorityRules.value))
const issues = computed(() => validateAuthority(rules.value))

// "Who" is one picker over people, job titles, teams and roles
const ROLES: MemberRole[] = ['owner', 'admin', 'approver', 'viewer']
const teams = computed(() => [...new Set([...sopee.departments.value.map((d) => d.name), ...sopee.members.value.map((m) => m.team)].filter((t) => t?.trim()))].sort())
const titles = computed(() => [...new Set(sopee.members.value.map((m) => m.role ?? '').filter((t) => t.trim()))].sort())
const whoOptions = computed<PickerOption[]>(() => [
  ...sopee.members.value.map((m) => ({ value: `person:${m.id}`, label: m.name, hint: [m.role, m.team].filter(Boolean).join(' · ') || 'Person', initials: m.initials })),
  ...titles.value.map((t) => ({ value: `title:${t}`, label: t, hint: 'Anyone with this job title' })),
  ...teams.value.map((t) => ({ value: `team:${t}`, label: `${t} team`, hint: 'Anyone in this team' })),
  ...ROLES.map((r) => ({ value: `role:${r}`, label: `${ACCESS_LABEL[r]}s`, hint: 'Workspace role' })),
])
function whoOf(rule: AuthorityRule) {
  return computed<string[]>({
    get: () => [
      ...rule.who.people.map((p) => `person:${p}`), ...rule.who.titles.map((t) => `title:${t}`),
      ...rule.who.teams.map((t) => `team:${t}`), ...rule.who.roles.map((r) => `role:${r}`),
    ],
    set: (values) => {
      const pick = (prefix: string) => values.filter((v) => v.startsWith(`${prefix}:`)).map((v) => v.slice(prefix.length + 1))
      // Anything typed that isn't on the list is a job title
      const typed = values.filter((v) => !/^(person|title|team|role):/.test(v))
      rule.who = { people: pick('person'), titles: [...pick('title'), ...typed], teams: pick('team'), roles: pick('role') as MemberRole[] }
    },
  })
}
const whoModels = computed(() => rules.value.map((r) => whoOf(r)))
const nameOf = (id: string) => sopee.memberById(id)?.name
const sentenceCase = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

function toggleType(rule: AuthorityRule, t: ChangeType) {
  rule.scope.changeTypes = rule.scope.changeTypes.includes(t) ? rule.scope.changeTypes.filter((x) => x !== t) : [...rule.scope.changeTypes, t]
}
function addRule() {
  rules.value.push({ id: `rule-${Math.random().toString(36).slice(2, 10)}`, who: { people: [], titles: [], teams: [], roles: [] }, scope: { teams: [], changeTypes: [] } })
}
const removeRule = (i: number) => rules.value.splice(i, 1)
const resetDefaults = () => (rules.value = clone(DEFAULT_AUTHORITY_RULES))

const saving = ref(false)
async function save() {
  if (issues.value.length) return
  saving.value = true
  const r = await sopee.saveAuthority(rules.value)
  saving.value = false
  if (r.error) return notify(r.error)
  const changed = r.data?.changed ?? 0
  notify(changed ? `Saved. ${changed} open ${changed === 1 ? 'decision' : 'decisions'} re-checked with a new result` : 'Decision authority saved')
}

// Try it: would this person be allowed to make this decision?
const testPerson = ref<string[]>([])
const testTeams = ref<string[]>([])
const testType = ref<ChangeType>('policy')
const verdict = computed(() => {
  const m = sopee.memberById(testPerson.value[0] ?? '')
  if (!m) return null
  return checkAuthority(rules.value, { userId: m.id, name: m.name, title: m.role ?? '', team: m.team, role: m.access }, { teams: testTeams.value, changeType: testType.value })
})
const personOptions = computed<PickerOption[]>(() => sopee.members.value.map((m) => ({ value: m.id, label: m.name, hint: [m.role, m.team].filter(Boolean).join(' · '), initials: m.initials })))
const waiting = computed(() => sopee.decisions.value.filter((d) => d.kind === 'decision' && !d.confirmedAt && (d.authority === 'unauthorized' || d.authority === 'unclear') && (d.status === 'detected' || d.status === 'matched')).length)
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-start gap-3">
      <p class="min-w-0 flex-1 self-center text-[12.5px] text-ink-4">
        {{ sopee.authorityCustomized.value ? `${rules.length} ${rules.length === 1 ? 'rule' : 'rules'} · last saved ${sopee.authorityUpdatedAt.value ? timeAgo(sopee.authorityUpdatedAt.value) : ''}` : 'Using the default: owners and admins can decide anything.' }}
        <template v-if="waiting"> · <NuxtLink to="/decisions?filter=confirm" class="text-ink-2 hover:underline">{{ waiting }} {{ waiting === 1 ? 'decision needs' : 'decisions need' }} confirming</NuxtLink></template>
        <template v-if="readonly"> · Only owners and admins can change these.</template>
        <template v-else-if="locked"> · In this shared demo the rules stay as they are for the next visitor. Change them here to see the effect in Try it; nothing is saved.</template>
      </p>
      <div v-if="!readonly" class="flex items-center gap-2">
        <UiButton v-if="dirty" variant="ghost" @click="rules = clone(sopee.authorityRules.value)">Discard changes</UiButton>
        <UiButton v-if="!locked" variant="primary" :disabled="!dirty || saving || !!issues.length" @click="save">{{ saving ? 'Saving…' : 'Save rules' }}</UiButton>
      </div>
    </div>

    <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div class="flex min-w-0 flex-col gap-3">
        <UiCard v-for="(rule, i) in rules" :key="rule.id" as="article" :aria-label="`Rule ${i + 1}`">
          <header class="flex items-center gap-2 border-b-[0.5px] border-line-soft px-3 py-2.5">
            <span class="grid size-6 shrink-0 place-items-center rounded-md bg-surface-chip text-[12px] font-semibold text-ink-2">{{ i + 1 }}</span>
            <p class="min-w-0 flex-1 text-[13.5px]/5 text-pretty text-ink-1">
              <span class="font-medium">{{ sentenceCase(describeWho(rule.who, nameOf)) }}</span> can decide {{ describeScope(rule.scope) }}
            </p>
            <UiButton v-if="!readonly" size="sm" variant="ghost" icon :aria-label="`Delete rule ${i + 1}`" @click="removeRule(i)"><PhTrash aria-hidden="true" /></UiButton>
          </header>
          <div class="grid gap-x-4 gap-y-4 p-4 sm:grid-cols-[96px_minmax(0,1fr)]">
            <p class="sp-label pt-1.5">Who</p>
            <UiPicker
              v-model="whoModels[i]!.value" :options="whoOptions" custom :readonly="readonly"
              add-label="Add people" placeholder="A person, job title, team or role" empty-label="Nobody yet"
              :invalid="!rule.who.people.length && !rule.who.titles.length && !rule.who.teams.length && !rule.who.roles.length"
            />

            <p class="sp-label pt-1.5">Can decide</p>
            <div class="flex min-w-0 flex-col gap-3">
              <div class="flex flex-wrap gap-1.5" role="group" :aria-label="`Kinds of change rule ${i + 1} covers`">
                <button
                  v-for="(t, k) in CHANGE_TYPES" :key="k" type="button" :disabled="readonly"
                  class="h-7 rounded-full px-3 text-[12.5px] ring-[0.5px] transition-colors"
                  :class="rule.scope.changeTypes.includes(k) ? 'bg-accent-soft font-medium text-accent-ink ring-accent-line' : 'text-ink-3 ring-line-field hover:bg-surface-hover'"
                  :aria-pressed="rule.scope.changeTypes.includes(k)" :title="t.hint" @click="toggleType(rule, k)"
                >{{ t.label }}</button>
                <span class="self-center text-[12px] text-ink-4">{{ rule.scope.changeTypes.length ? '' : 'Any kind of change' }}</span>
              </div>
              <div>
                <p class="mb-1 text-[12px] text-ink-4">Affecting these teams (none chosen: any team)</p>
                <TeamPicker v-model="rule.scope.teams" :also="teams" :readonly="readonly" empty-label="Any team" />
              </div>
            </div>

            <label :for="`note-${rule.id}`" class="sp-label pt-1.5">Why</label>
            <input :id="`note-${rule.id}`" v-model="rule.note" class="sp-field" maxlength="300" placeholder="Optional, e.g. Approved by the leadership team in March" :readonly="readonly">
          </div>
        </UiCard>

        <p v-if="!rules.length" class="rounded-[10px] bg-surface-well px-4 py-3 text-[13px]/5 text-ink-3">With no rules, nobody can decide on their own: every decision waits for an owner or admin to confirm it.</p>
        <p v-for="issue in issues" :key="issue" class="text-[12.5px] text-bad" role="alert">{{ issue }}</p>
        <div v-if="!readonly" class="flex flex-wrap gap-2">
          <UiButton @click="addRule"><PhPlus aria-hidden="true" /> Add rule</UiButton>
          <UiButton v-if="sopee.authorityCustomized.value || dirty" variant="ghost" @click="resetDefaults">Use the default</UiButton>
        </div>
      </div>

      <!-- Try it -->
      <UiTray title="Try it" class="self-start xl:sticky xl:top-4">
        <div class="flex flex-col gap-3 p-3.5">
          <div>
            <p class="mb-1 text-[12.5px] font-medium text-ink-2">If this person decides</p>
            <UiPicker v-model="testPerson" :options="personOptions" single add-label="Choose a person" empty-label="Nobody chosen" />
          </div>
          <div>
            <p class="mb-1 text-[12.5px] font-medium text-ink-2">a change affecting</p>
            <TeamPicker v-model="testTeams" :also="teams" choose-only empty-label="No team named" />
          </div>
          <div>
            <p class="mb-1 text-[12.5px] font-medium text-ink-2" aria-hidden="true">that is a</p>
            <UiPicker :model-value="[testType]" :options="CHANGE_TYPE_OPTIONS" single variant="field" label="that is a" @update:model-value="(v) => (testType = v[0] as ChangeType)" />
          </div>
          <div v-if="verdict" class="flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[12.5px]/[18px]" :class="verdict.status === 'authorized' ? 'bg-ok-soft' : 'bg-warn-soft'" aria-live="polite">
            <component :is="verdict.status === 'authorized' ? PhCheckCircle : verdict.status === 'unclear' ? PhQuestion : PhWarningCircle" :size="16" weight="fill" class="mt-px shrink-0" :class="verdict.status === 'authorized' ? 'text-ok' : 'text-warn'" aria-hidden="true" />
            <span class="text-ink-2"><span class="font-medium text-ink-1">{{ verdict.status === 'authorized' ? 'Allowed.' : 'Needs confirming.' }}</span> {{ verdict.reason }}</span>
          </div>
          <p v-else class="text-[12px] text-ink-4">Choose a person to see whether these rules let them decide it.</p>
        </div>
      </UiTray>
    </div>
  </div>
</template>
