<script setup lang="ts">
import { PhArrowCounterClockwise, PhLockSimple } from '@phosphor-icons/vue'

/*
 * Above every page of a visitor's private copy of the demo (server/utils/demo-copies.ts): whose it
 * is, that what was there before them was written for the demo, and a way to start over.
 */
const sopee = useSopee()
const { shortDate } = useFormat()
const toast = useToast()

const asking = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
watch(asking, (v) => v && (error.value = null))

async function startOver() {
  busy.value = true
  error.value = null
  const r = await sopee.restartDemo()
  busy.value = false
  if (r.error) {
    error.value = r.error
    return
  }
  asking.value = false
  await navigateTo('/')
  toast.notify('You have a fresh copy of the demo')
}
</script>

<template>
  <div v-if="sopee.org.value.demoCopy" role="note" data-testid="demo-copy-banner" class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b-[0.5px] border-line bg-accent-soft px-4 py-1.5 text-[12.5px]/5 text-ink-2 sm:px-5">
    <PhLockSimple :size="14" weight="fill" class="shrink-0 text-accent-ink" aria-hidden="true" />
    <p class="min-w-0 flex-[1_1_20rem]">
      <span class="font-medium text-ink-1">Your private copy of the demo.</span>
      Only you see what you change here. What was here when you arrived is sample data, marked Sample<template v-if="sopee.org.value.demoExpiresAt">; this copy is deleted {{ shortDate(sopee.org.value.demoExpiresAt) }}</template>.
    </p>
    <UiButton size="sm" variant="ghost" data-testid="demo-start-over" @click="asking = true"><PhArrowCounterClockwise weight="bold" aria-hidden="true" /> Start over</UiButton>
    <UiConfirmDialog
      v-model:open="asking"
      title="Start over with a fresh copy?"
      description="Everything you added or changed in this copy is deleted, and you get the demo as every visitor first sees it."
      confirm-label="Start over"
      busy-label="Making a fresh copy…"
      :busy="busy"
      :error="error"
      @confirm="startOver"
    >
      <!-- A form, so the dialog stays open while the fresh copy is made -->
      <template #fields />
    </UiConfirmDialog>
  </div>
</template>
