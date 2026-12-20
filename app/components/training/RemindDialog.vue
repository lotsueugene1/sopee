<script setup lang="ts">
/** Reminds people who haven't finished a training, with a message if wanted: everyone offered is chosen to start with */
const open = defineModel<boolean>('open', { default: false })
const { training, people } = defineProps<{ training: { id: string; title: string }; people: { userId: string; name: string }[] }>()
const emit = defineEmits<{ sent: [] }>()
const store = useTraining()
const { notify } = useToast()

const chosen = ref<string[]>([])
const busy = ref(false)
const error = ref<string | null>(null)
watch(open, (v) => {
  if (!v) return
  chosen.value = people.map((p) => p.userId)
  error.value = null
})
const options = computed(() => people.map((p) => ({ value: p.userId, label: p.name || 'Someone' })))
const one = computed(() => people.length === 1)

async function send(message: string) {
  if (!chosen.value.length) return (error.value = 'Choose who to remind.')
  busy.value = true
  const r = await store.remind(training.id, chosen.value, message)
  busy.value = false
  if (r.error || !r.data) return (error.value = r.error ?? 'Couldn’t send the reminders.')
  const { reminded, asked } = r.data
  const skipped = asked - reminded
  notify(
    reminded === 0 ? `Already reminded today. Try again tomorrow.`
      : `Reminded ${reminded === 1 ? (one.value ? people[0]!.name : '1 person') : `${reminded} people`}${skipped ? `. ${skipped} already reminded today` : ''}`,
  )
  open.value = false
  emit('sent')
}
</script>

<template>
  <UiConfirmDialog
    v-model:open="open"
    :title="one ? `Remind ${people[0]?.name || 'them'}?` : `Remind people about ${training.title}?`"
    :description="`They’re told under the bell, with a link to ${training.title}. Each person is reminded at most once a day.`"
    confirm-label="Send reminder" busy-label="Sending…" :busy="busy" :error="error"
    reason-label="Message (optional)" reason-optional reason-placeholder="Add a note for them"
    @confirm="send"
  >
    <template v-if="!one" #fields>
      <div>
        <span class="mb-1 block text-[12px] font-medium text-ink-2" aria-hidden="true">Who to remind</span>
        <UiPicker v-model="chosen" label="Who to remind" :options="options" empty-label="Nobody chosen" />
      </div>
    </template>
  </UiConfirmDialog>
</template>
