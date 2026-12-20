<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { DialogClose } from 'reka-ui'
import type { PickerOption } from '~/components/ui/Picker.vue'
import type { AudienceLine } from '~/composables/useTraining'
import { ROLE_PLURAL, type TrainingPage } from '#shared/training'
import type { MemberRole } from '#shared/types/sopee'
import { initials } from '~/utils/workspace-map'

/** Everyone, roles, teams and people in one field; teams and roles cover whoever joins them later */
const open = defineModel<boolean>('open', { default: false })
const { page } = defineProps<{ page: TrainingPage }>()
const emit = defineEmits<{ assigned: [] }>()
const sopee = useSopee()
const training = useTraining()
const { notify } = useToast()

const chosen = ref<string[]>([])
const required = ref(true)
const error = ref('')
const busy = ref(false)
watch(open, (v) => {
  if (!v) return
  chosen.value = []
  required.value = true
  error.value = ''
})

const ROLES: MemberRole[] = ['viewer', 'approver', 'admin', 'owner']
const options = computed<PickerOption[]>(() => [
  { value: 'everyone', label: 'Everyone', hint: 'Everyone in the workspace, now and later' },
  ...ROLES.map((r) => ({ value: `role:${r}`, label: ROLE_PLURAL[r], hint: 'Role' })),
  ...sopee.departments.value.map((d) => ({ value: `team:${d.id}`, label: `${d.name} team`, hint: 'Team' })),
  ...sopee.members.value.map((m) => ({ value: `person:${m.id}`, label: m.name, hint: m.email, initials: initials(m.name) })),
])

function lineOf(v: string): AudienceLine {
  if (v === 'everyone') return { kind: 'everyone' }
  const [kind, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)]
  if (kind === 'role') return { kind: 'role', role: id as MemberRole }
  if (kind === 'team') return { kind: 'team', departmentId: id }
  return { kind: 'person', userId: id }
}

async function assign() {
  error.value = ''
  if (!chosen.value.length) {
    error.value = 'Choose who to assign it to.'
    return
  }
  busy.value = true
  const r = await training.assign(page.id, chosen.value.map(lineOf), required.value)
  busy.value = false
  if (r.error) {
    error.value = r.error
    return
  }
  notify(page.status === 'draft' ? 'Saved. They’re assigned when you publish it' : 'Assigned')
  open.value = false
  emit('assigned')
}
</script>

<template>
  <UiDialog v-model:open="open" :width="520">
    <template #title>Assign {{ page.title }}</template>
    <template #description>Whoever joins a team or role later is assigned it too.<template v-if="page.status === 'draft'"> Nobody is assigned until you publish it.</template></template>
    <form id="training-assign" class="flex flex-col gap-4 p-5" @submit.prevent="assign">
      <div class="flex flex-col gap-1.5">
        <span id="ta-who" class="text-[12px] font-medium text-ink-2">Assign to</span>
        <UiPicker v-model="chosen" :options="options" label="Assign to" add-label="Add people, teams or roles" placeholder="Find a person, team or role" :invalid="!!error && !chosen.length" aria-labelledby="ta-who" />
      </div>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1.5 text-[12px] font-medium text-ink-2">Required or optional</legend>
        <UiChoiceCard v-model="required" name="ta-required" :value="true" title="Required" :hint="page.dueDays ? `On their To do list, due ${page.dueDays} ${page.dueDays === 1 ? 'day' : 'days'} after it’s assigned.` : 'On their To do list.'" />
        <UiChoiceCard v-model="required" name="ta-required" :value="false" title="Optional" hint="Under Optional: they may take it, but don’t have to." />
      </fieldset>
    </form>
    <template #footer>
      <p v-if="error" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
      <DialogClose as-child><UiButton :disabled="busy">Cancel</UiButton></DialogClose>
      <UiButton variant="primary" type="submit" form="training-assign" :disabled="busy">{{ busy ? 'Assigning…' : 'Assign' }}</UiButton>
    </template>
  </UiDialog>
</template>
