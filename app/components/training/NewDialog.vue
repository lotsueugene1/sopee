<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { DialogClose } from 'reka-ui'
import { TITLE_MAX } from '#shared/training'

/** Starts a draft and opens it, to choose its documents */
const open = defineModel<boolean>('open', { default: false })
const training = useTraining()

const title = ref('')
const error = ref('')
const busy = ref(false)
watch(open, (v) => {
  if (!v) return
  title.value = ''
  error.value = ''
})

async function create() {
  error.value = ''
  if (!title.value.trim()) {
    error.value = 'Give the training a title.'
    return
  }
  busy.value = true
  const r = await training.create(title.value.trim())
  busy.value = false
  if (r.error || !r.data) {
    error.value = r.error ?? 'Could not create the training.'
    return
  }
  open.value = false
  await navigateTo(`/training/${r.data.id}/manage`)
}
</script>

<template>
  <UiDialog v-model:open="open" :width="460">
    <template #title>New training</template>
    <template #description>Next, choose its documents and who it’s for. Nobody is assigned until you publish it.</template>
    <form id="training-new" class="flex flex-col gap-3 p-5" @submit.prevent="create">
      <div>
        <label for="tn-title" class="mb-1 block text-[12px] font-medium text-ink-2">Title</label>
        <input id="tn-title" v-model="title" class="sp-field" :maxlength="TITLE_MAX" placeholder="e.g. New employees: week 1" :aria-invalid="!!error" autocomplete="off">
      </div>
    </form>
    <template #footer>
      <p v-if="error" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
      <DialogClose as-child><UiButton :disabled="busy">Cancel</UiButton></DialogClose>
      <UiButton variant="primary" type="submit" form="training-new" :disabled="busy">{{ busy ? 'Creating…' : 'Create' }}</UiButton>
    </template>
  </UiDialog>
</template>
