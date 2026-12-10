<script setup lang="ts">
import { ChevronLeft, TriangleAlert } from 'lucide-vue-next'
import { isDepartmentCode, uniqueCode } from '#shared/library'

/*
 * Adds a team. A team is a department: it groups documents in the Library and starts their numbers
 * (CS-001), so it needs a short code as well as a name, and the code can't change later. The one
 * form for it, in Organization → Departments (`inline`) and inside the team picker, so a team can
 * be added wherever one is chosen. Owners and admins only; the database refuses anyone else.
 */
const { name = '', inline = false, noun = 'team' } = defineProps<{
  /** What was typed in the picker */
  name?: string
  /** A row (Departments) instead of the picker's stacked form */
  inline?: boolean
  /** "department" where the Library calls them that */
  noun?: 'team' | 'department'
}>()
const emit = defineEmits<{ done: [team: { id: string; name: string }]; cancel: [] }>()
const sopee = useSopee()
const { departments } = sopee
const id = useId()

const form = reactive({ name, code: '', touched: false, error: '', busy: false })
watchEffect(() => {
  if (!form.touched) form.code = uniqueCode(form.name, departments.value.map((d) => d.code))
})
const nameInput = useTemplateRef<HTMLInputElement>('nameInput')
onMounted(() => nameInput.value?.focus())

async function submit() {
  form.error = ''
  const n = form.name.trim().replace(/\s+/g, ' ')
  if (!n) return (form.error = `Name the ${noun}.`)
  if (departments.value.some((d) => d.name.trim().toLowerCase() === n.toLowerCase())) return (form.error = `There’s already a ${noun} called ${n}.`)
  if (!isDepartmentCode(form.code)) return (form.error = 'Use 2 to 6 capital letters or digits for the code, starting with a letter.')
  if (departments.value.some((d) => d.code === form.code)) return (form.error = `Another ${noun} already uses ${form.code}.`)
  // Hold the code: once the department exists, its code is taken and the suggestion would move on
  const code = form.code
  form.touched = true
  form.busy = true
  const r = await sopee.createDepartment(n, code)
  form.busy = false
  if (r.error) return (form.error = r.error)
  const made = departments.value.find((d) => d.code === code)
  if (!made) return (form.error = 'It was added, but couldn’t be found. Reload the page.')
  emit('done', { id: made.id, name: made.name })
}
</script>

<template>
  <form :class="inline ? 'flex flex-wrap items-end gap-2' : 'flex flex-col gap-2.5'" @submit.prevent="submit" @keydown.esc.prevent.stop="emit('cancel')">
    <div v-if="!inline" class="flex items-center gap-1">
      <UiButton type="button" size="sm" variant="ghost" icon aria-label="Back to the list" @click="emit('cancel')"><ChevronLeft aria-hidden="true" /></UiButton>
      <p class="text-[13px] font-medium text-ink-1">New {{ noun }}</p>
    </div>
    <div class="flex items-end gap-2" :class="inline ? 'contents' : ''">
      <div class="min-w-0 flex-1" :class="inline && 'min-w-45'">
        <label :for="`${id}-name`" class="mb-1 block text-[12px] font-medium text-ink-2">Name</label>
        <input :id="`${id}-name`" ref="nameInput" v-model="form.name" class="sp-field" :class="!inline && 'h-8'" maxlength="80" placeholder="Customer Support">
      </div>
      <div :class="inline ? 'w-24' : 'w-20'">
        <label :for="`${id}-code`" class="mb-1 block text-[12px] font-medium text-ink-2">Code</label>
        <input
          :id="`${id}-code`" v-model="form.code" class="sp-field font-mono uppercase" :class="!inline && 'h-8'" maxlength="6" placeholder="CS"
          @input="form.touched = true; form.code = form.code.toUpperCase()"
        >
      </div>
    </div>
    <template v-if="inline">
      <UiButton variant="primary" type="submit" :disabled="form.busy">{{ form.busy ? 'Adding…' : 'Add' }}</UiButton>
      <UiButton type="button" variant="ghost" @click="emit('cancel')">Cancel</UiButton>
    </template>
    <p class="text-[11.5px]/4 text-ink-4" :class="inline && 'w-full'">
      <template v-if="noun === 'team'">Teams are the Library’s departments too, so its documents are numbered </template>
      <template v-else>Its documents are numbered </template>
      <span class="font-mono">{{ form.code || 'CS' }}-001</span>. The code can’t be changed later.
    </p>
    <p v-if="form.error" class="flex items-start gap-1.5 text-[12px] text-bad" :class="inline && 'w-full'" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ form.error }}</p>
    <div v-if="!inline" class="flex justify-end">
      <UiButton size="sm" variant="primary" type="submit" :disabled="form.busy">{{ form.busy ? 'Adding…' : `Add ${noun}` }}</UiButton>
    </div>
  </form>
</template>
