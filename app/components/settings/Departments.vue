<script setup lang="ts">
import { PhTreeStructure } from '@phosphor-icons/vue'
import { Plus, Trash2 } from 'lucide-vue-next'
import { nextDocumentNumber } from '#shared/library'
import type { Department } from '#shared/types/sopee'

/*
 * Departments group the Library and give documents their number prefix (OPS-001). They're also the
 * workspace's teams. A code is permanent once documents use it, so only the name can change
 * (click it to rename it everywhere it's used); an empty department can go.
 */
const sopee = useSopee()
const { departments, isAdmin } = sopee
const { notify } = useToast()

const adding = ref(false)
function added(team: { name: string }) {
  notify(`${team.name} added`)
  adding.value = false
}

async function rename(d: Department, name: string) {
  const r = await sopee.renameDepartment(d.id, name)
  if (r.error) return notify(r.error)
  if (r.data?.changed) notify(departmentRenamedMessage(r.data))
}

// The dialog closes before it confirms, so which one goes is kept apart from whether it's open
const removing = ref<Department | null>(null)
const removeOpen = ref(false)
function askRemove(d: Department) {
  removing.value = d
  removeOpen.value = true
}
async function remove() {
  const d = removing.value
  if (!d) return
  const r = await sopee.deleteDepartment(d.id)
  notify(r.error ?? `${d.name} deleted`)
}
</script>

<template>
  <UiTray :icon="PhTreeStructure" title="Departments" :meta="`${departments.length} · each gives its documents their number`">
    <template v-if="isAdmin && !adding" #actions><UiButton size="sm" variant="ghost" @click="adding = true"><Plus aria-hidden="true" /> Add</UiButton></template>
    <ul>
      <li v-for="d in departments" :key="d.id" class="sp-card-row flex min-h-12 items-center gap-3">
        <span class="w-14 shrink-0 font-mono text-[12px] text-ink-3">{{ d.code }}</span>
        <span class="min-w-0 flex-1">
          <UiInlineText
            :value="d.name" :readonly="!isAdmin" required :label="`Name of ${d.name}`" class="max-w-[280px] text-[13px] font-medium"
            @save="(name) => rename(d, name)"
          />
          <span class="block text-[12px] text-ink-4">{{ d.documentCount }} {{ d.documentCount === 1 ? 'document' : 'documents' }} · next is <span class="font-mono">{{ nextDocumentNumber(d) }}</span></span>
        </span>
        <span v-if="isAdmin" class="flex shrink-0 gap-1">
          <UiButton
            size="sm" variant="ghost" icon :aria-label="d.documentCount ? `${d.name} has documents, so it can’t be deleted` : `Delete ${d.name}`"
            :title="d.documentCount ? 'Move its documents to another department first' : undefined" :disabled="!!d.documentCount" @click="askRemove(d)"
          ><Trash2 aria-hidden="true" /></UiButton>
        </span>
      </li>
      <li v-if="!departments.length && !adding" class="px-4 py-3 text-[12.5px] text-ink-4">No departments yet. Documents created without one go into General.</li>
    </ul>
    <TeamCreateForm v-if="adding" inline noun="department" class="sp-card-row bg-surface-well/60" @done="added" @cancel="adding = false" />
    <UiConfirmDialog
      v-model:open="removeOpen" danger :title="`Delete ${removing?.name}?`" confirm-label="Delete department"
      :description="`It has no documents. Its code ${removing?.code} can be used again by a new department.`"
      @confirm="remove"
    />
  </UiTray>
</template>
