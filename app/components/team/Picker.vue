<script setup lang="ts">
import { renameTeamIn } from '#shared/workflow'
import type { PickerOption } from '~/components/ui/Picker.vue'

/*
 * Choose teams, wherever a team is chosen: a member's team, a document's department, the teams in
 * approval and authority rules. A team is a department. Owners and admins can add one or rename
 * one right here; a rename is carried to every place the team is used (members, decisions, rules,
 * and any unsaved edits on screen), so there's never a second spelling to keep in step.
 *
 * `by="name"` keeps team names (members, rules); `by="id"` keeps a department's id (documents).
 * Team names in use that aren't departments (older data) can be offered with `also`.
 */
const model = defineModel<string[]>({ required: true })
const {
  by = 'name', single = false, variant = 'chips', readonly = false, chooseOnly = false, invalid = false, noun = 'team',
  noneLabel, label, emptyLabel = 'No team', addLabel = 'Add team', also = [],
} = defineProps<{
  by?: 'name' | 'id'
  single?: boolean
  variant?: 'chips' | 'field' | 'cell' | 'property'
  readonly?: boolean
  /** Only choose from the list: no adding or renaming (trying rules out) */
  chooseOnly?: boolean
  invalid?: boolean
  /** "department" where the Library calls them that */
  noun?: 'team' | 'department'
  noneLabel?: string
  label?: string
  emptyLabel?: string
  addLabel?: string
  also?: string[]
}>()
const sopee = useSopee()
const { departments, isAdmin } = sopee
const { notify } = useToast()

const manage = computed(() => isAdmin.value && !readonly && !chooseOnly)
const key = (s: string) => s.trim().toLowerCase()
const options = computed<PickerOption[]>(() => {
  const deps = departments.value.map((d) => ({ value: by === 'id' ? d.id : d.name, label: d.name, hint: d.code }))
  if (by === 'id') return deps
  const seen = new Set(departments.value.map((d) => key(d.name)))
  const older: PickerOption[] = []
  for (const t of also.map((t) => t.trim())) {
    if (!t || seen.has(key(t))) continue
    seen.add(key(t))
    older.push({ value: t, label: t, hint: `Not a ${noun} on the list`, canRename: false })
  }
  return [...deps, ...older]
})

// A name saved in another spelling ("support") shows as the department it means ("Support");
// it's only rewritten if someone changes the choice
const canonical = (v: string) => (by === 'name' ? departments.value.find((d) => key(d.name) === key(v))?.name ?? v : v)
const choice = computed({
  get: () => model.value.map(canonical),
  set: (v: string[]) => (model.value = v),
})

async function rename(value: string, name: string): Promise<string | null> {
  const dep = departments.value.find((d) => (by === 'id' ? d.id === value : key(d.name) === key(value)))
  if (!dep) return `Only ${noun}s on the list can be renamed here.`
  const r = await sopee.renameDepartment(dep.id, name)
  if (r.error) return r.error
  if (r.data?.changed) notify(departmentRenamedMessage(r.data))
  return null
}
function added(team: { id: string; name: string }, done: (value: string) => void) {
  notify(`${team.name} added`)
  done(by === 'id' ? team.id : team.name)
}

// A team renamed anywhere (here, another picker, Organization) renames it in this choice too
watch(sopee.teamRenamed, (r) => {
  if (!r || by !== 'name') return
  const next = renameTeamIn(model.value, r.from, r.to)
  if (next.join('\n') !== model.value.join('\n')) model.value = next
})

const plural = computed(() => `${noun}s`)
</script>

<template>
  <UiPicker
    v-model="choice" :options="options" :single="single" :variant="variant" :readonly="readonly" :invalid="invalid"
    :none-label="noneLabel" :label="label" :empty-label="emptyLabel" :add-label="addLabel"
    :placeholder="manage ? `Find or add a ${noun}` : `Find a ${noun}`"
    :no-match-label="!departments.length && !manage ? `No ${plural} yet. Owners and admins add them.` : manage ? 'No matches' : `No ${noun} by that name. Owners and admins add ${plural}.`"
    :rename="manage ? rename : undefined" :rename-hint="`Renames the ${noun} everywhere it’s used: members, decisions and rules.`"
  >
    <template v-if="manage" #create="{ typed, done, back }">
      <TeamCreateForm :name="typed" :noun="noun" @done="(t) => added(t, done)" @cancel="back" />
    </template>
  </UiPicker>
</template>
