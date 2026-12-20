<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogOverlay, AlertDialogPortal, AlertDialogRoot, AlertDialogTitle } from 'reka-ui'

/** Asks before something that can't be undone from the UI, or that has effects worth spelling out (the default slot,
 * under the description). It can also ask why (`reasonLabel`) and take fields (`fields` slot); then it stays open while
 * the parent works (`busy`), shows `error`, and the parent closes it when done. */
const open = defineModel<boolean>('open', { default: false })
const {
  title, description, confirmLabel = 'Confirm', danger = false,
  reasonLabel, reasonPlaceholder, reasonOptional = false, busy = false, busyLabel, error,
} = defineProps<{
  title: string
  description: string
  confirmLabel?: string
  danger?: boolean
  reasonLabel?: string
  reasonPlaceholder?: string
  /** The reason may be left empty */
  reasonOptional?: boolean
  busy?: boolean
  busyLabel?: string
  error?: string | null
}>()
// With reasonLabel, confirm carries the reason
const emit = defineEmits<{ confirm: [reason: string] }>()

const formId = useId()
const slots = useSlots()
const asks = computed(() => !!reasonLabel || !!slots.fields)
const reason = ref('')
const problem = ref('')
watch(open, (v) => {
  if (!v) return
  reason.value = ''
  problem.value = ''
})
function submit() {
  problem.value = ''
  if (reasonLabel && !reasonOptional && reason.value.trim().length < 3) {
    problem.value = 'Say why, in a few words.'
    return
  }
  if (busy) return
  emit('confirm', reason.value.trim())
}
const shownError = computed(() => problem.value || error || '')
// The primary button's gradient is an image, drawn over any background colour: a danger button drops it
const dangerClass = '!bg-none !bg-bad !shadow-none hover:!bg-bad/90'
</script>

<template>
  <AlertDialogRoot v-model:open="open">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <AlertDialogContent
        class="fixed top-1/2 left-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card"
        @escape-key-down="busy && $event.preventDefault()"
      >
        <div class="p-5">
          <AlertDialogTitle class="text-[15px] font-semibold text-ink-1">{{ title }}</AlertDialogTitle>
          <AlertDialogDescription class="mt-1.5 text-[13px]/5 text-ink-3">{{ description }}</AlertDialogDescription>
          <div v-if="$slots.default" class="mt-3 text-[13px]/5 text-ink-2"><slot /></div>
          <form v-if="asks" :id="formId" class="mt-4 flex flex-col gap-3" @submit.prevent="submit">
            <slot name="fields" />
            <div v-if="reasonLabel">
              <label :for="`${formId}-reason`" class="mb-1 block text-[12px] font-medium text-ink-2">{{ reasonLabel }}</label>
              <textarea :id="`${formId}-reason`" v-model="reason" rows="2" maxlength="500" class="sp-field h-auto resize-y py-2 text-[13px]/5" :placeholder="reasonPlaceholder" :aria-invalid="!!problem" />
            </div>
          </form>
        </div>
        <div class="sp-card-foot flex flex-wrap items-center justify-end gap-2">
          <p v-if="shownError" class="mr-auto flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ shownError }}</p>
          <AlertDialogCancel as-child><UiButton :disabled="busy">Cancel</UiButton></AlertDialogCancel>
          <UiButton v-if="asks" variant="primary" type="submit" :form="formId" :disabled="busy" :class="danger && dangerClass">
            {{ busy ? busyLabel ?? `${confirmLabel}…` : confirmLabel }}
          </UiButton>
          <AlertDialogAction v-else as-child>
            <UiButton variant="primary" :class="danger && dangerClass" @click="emit('confirm', '')">{{ confirmLabel }}</UiButton>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
