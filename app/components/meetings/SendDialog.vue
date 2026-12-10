<script setup lang="ts">
import { PhChatCircleText, PhIdentificationBadge, PhTrash } from '@phosphor-icons/vue'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { NOTETAKER_NAME, PLATFORM_LABEL, meetingPlatform } from '#shared/meetings'

/** Sends the notetaker: a meeting link, an optional title, and the requester's consent confirmation. */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ sent: [id: string] }>()
const sopee = useSopee()

const url = ref('')
const title = ref('')
const consent = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
watch(open, (v) => {
  if (!v) return
  url.value = ''
  title.value = ''
  consent.value = false
  error.value = null
})

const platform = computed(() => meetingPlatform(url.value))
const urlHint = computed(() => {
  if (!url.value.trim()) return 'A Zoom, Google Meet or Microsoft Teams meeting link.'
  return platform.value ? `${PLATFORM_LABEL[platform.value]} meeting` : 'That isn’t a Zoom, Google Meet or Teams meeting link.'
})

async function submit() {
  if (!platform.value || !consent.value || busy.value) return
  busy.value = true
  error.value = null
  const r = await sopee.sendNotetaker(url.value.trim(), title.value.trim(), consent.value)
  busy.value = false
  if (r.error) {
    error.value = r.error
    return
  }
  open.value = false
  if (r.id) emit('sent', r.id)
}

const WHAT_HAPPENS = [
  { icon: PhIdentificationBadge, text: `It joins as “${NOTETAKER_NAME}”, shows a Recording notice as its video, and says it’s recording in the chat.` },
  { icon: PhChatCircleText, text: 'Anyone who types “stop recording” in the chat makes it leave, and nothing is kept.' },
  { icon: PhTrash, text: 'Sopee keeps the transcript under this workspace’s retention policy. The recording service’s copy is deleted once Sopee has it.' },
]
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-32px)] w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <form @submit.prevent="submit">
          <div class="sp-card-row">
            <DialogTitle class="text-[15px] font-semibold text-ink-1">Send the notetaker</DialogTitle>
            <DialogDescription class="mt-0.5 text-[12px] text-ink-4">It joins the call in a few seconds and transcribes it, so its decisions can reach your SOPs.</DialogDescription>
          </div>
          <div class="flex flex-col gap-4 p-4">
            <div>
              <label for="mt-url" class="mb-1.5 block text-[12px] font-medium text-ink-2">Meeting link</label>
              <div class="relative">
                <input id="mt-url" v-model="url" type="url" inputmode="url" required autocomplete="off" spellcheck="false" class="sp-field pr-9" placeholder="https://zoom.us/j/…" aria-describedby="mt-url-hint">
                <BrandSource v-if="platform" :kind="platform" :size="16" class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2" />
              </div>
              <p id="mt-url-hint" class="mt-1.5 text-[12px]" :class="url.trim() && !platform ? 'text-bad' : 'text-ink-4'">{{ urlHint }}</p>
            </div>
            <div>
              <label for="mt-title" class="mb-1.5 block text-[12px] font-medium text-ink-2">Name <span class="font-normal text-ink-4">(optional)</span></label>
              <input id="mt-title" v-model="title" maxlength="140" class="sp-field" placeholder="Weekly incident review">
            </div>
            <ul class="flex flex-col gap-2 rounded-[10px] bg-surface-well px-3.5 py-3 text-[12.5px]/[18px] text-ink-3">
              <li v-for="w in WHAT_HAPPENS" :key="w.text" class="flex gap-2.5">
                <component :is="w.icon" :size="15" weight="fill" class="mt-px shrink-0 text-ink-4" aria-hidden="true" />{{ w.text }}
              </li>
            </ul>
            <label class="flex items-start gap-2.5 text-[13px]/5 text-ink-1">
              <input v-model="consent" type="checkbox" required class="mt-[3px] size-3.5 shrink-0 accent-[var(--accent)]">
              <span>Everyone in this meeting has been told it will be recorded and transcribed, and any consent the law or our policies require has been given.</span>
            </label>
            <p v-if="error" role="alert" class="rounded-[8px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{{ error }}</p>
          </div>
          <div class="sp-card-foot flex justify-end gap-2">
            <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
            <UiButton variant="primary" type="submit" :disabled="!platform || !consent || busy">{{ busy ? 'Sending…' : 'Send notetaker' }}</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
