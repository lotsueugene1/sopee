<script setup lang="ts">
import { FileUp, LoaderCircle } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { PLATFORM_LABEL, durationLabel, parseTranscript, transcriptToMessages, transcriptTooLong } from '#shared/meetings'

/** Adds a transcript saved from a meeting app: a file or pasted text, a name, when it was, and consent. */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ added: [id: string] }>()
const sopee = useSopee()

const text = ref('')
const title = ref('')
const platform = ref('other')
const startedAt = ref('')
const consent = ref(false)
const fileName = ref<string | null>(null)
const reading = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
watch(open, (v) => {
  if (!v) return
  text.value = ''
  title.value = ''
  platform.value = 'other'
  startedAt.value = ''
  consent.value = false
  fileName.value = null
  error.value = null
})

const PLATFORMS = (['zoom', 'google_meet', 'teams', 'other'] as const).map((v) => ({ value: v, label: v === 'other' ? 'Another app' : PLATFORM_LABEL[v] }))

async function read(file: File | undefined) {
  if (!file) return
  reading.value = true
  error.value = null
  try {
    text.value = await transcriptText(file)
    fileName.value = file.name
    if (!title.value) title.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 140)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'That file couldn’t be read.'
  } finally {
    reading.value = false
  }
}

// What Sopee will keep, worked out as it's typed
const preview = computed(() => {
  if (!text.value.trim()) return null
  const messages = transcriptToMessages(parseTranscript(text.value), new Date(0).toISOString())
  if (!messages.length) return { ok: false, text: 'Sopee can’t tell who said what yet. Put each speaker’s name before what they said, like “Maria: …”.' }
  const tooLong = transcriptTooLong(messages)
  if (tooLong) return { ok: false, text: tooLong }
  const speakers = new Set(messages.map((m) => m.author_name))
  const span = Date.parse(messages.at(-1)!.sent_at) - Date.parse(messages[0]!.sent_at)
  const names = [...speakers].slice(0, 3).join(', ') + (speakers.size > 3 ? ` and ${speakers.size - 3} more` : '')
  return { ok: true, text: `${messages.length} ${messages.length === 1 ? 'turn' : 'turns'} from ${names}${span >= 60_000 ? `, ${durationLabel(span)}` : ''}` }
})

async function submit() {
  if (!preview.value?.ok || !consent.value || busy.value) return
  busy.value = true
  error.value = null
  const r = await sopee.addTranscript({
    text: text.value, title: title.value.trim(), platform: platform.value, consent: consent.value,
    startedAt: startedAt.value ? new Date(startedAt.value).toISOString() : undefined,
  })
  busy.value = false
  if (r.error) {
    error.value = r.error
    return
  }
  open.value = false
  if (r.id) emit('added', r.id)
}

const nowLocal = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-overlay" />
      <DialogContent class="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <form @submit.prevent="submit">
          <div class="sp-card-row">
            <DialogTitle class="text-[15px] font-semibold text-ink-1">Add a transcript</DialogTitle>
            <DialogDescription class="mt-0.5 text-[12px] text-ink-4">One saved from Zoom, Google Meet, Teams or another app. Sopee reads it for decisions, as it does a meeting the notetaker recorded.</DialogDescription>
          </div>
          <div class="flex flex-col gap-4 p-4">
            <div>
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label for="tr-text" class="text-[12px] font-medium text-ink-2">Transcript</label>
                <label class="sp-btn sp-btn-sm cursor-pointer" :class="reading && 'pointer-events-none opacity-60'">
                  <LoaderCircle v-if="reading" class="animate-spin" aria-hidden="true" /><FileUp v-else aria-hidden="true" /> {{ fileName ? 'Choose another file' : 'Choose a file' }}
                  <input type="file" :accept="TRANSCRIPT_ACCEPT" class="sr-only" :disabled="reading" @change="read(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''">
                </label>
              </div>
              <textarea
                id="tr-text" v-model="text" rows="8" spellcheck="false" aria-describedby="tr-text-hint"
                class="sp-field h-auto! min-h-40 resize-y py-2 font-mono text-[12px]/[18px]"
                placeholder="Paste it here, or choose a caption (.vtt, .srt), text or Word file.&#10;&#10;Maria Lopez: From Monday, refunds over $500 need a manager.&#10;James Chen: Agreed. I’ll tell support."
              />
              <p id="tr-text-hint" class="mt-1.5 text-[12px]" :class="preview && !preview.ok ? 'text-bad' : 'text-ink-4'" aria-live="polite">
                {{ preview?.text ?? 'Each turn needs the speaker’s name. Times are kept when the transcript has them.' }}
              </p>
            </div>
            <div>
              <label for="tr-title" class="mb-1.5 block text-[12px] font-medium text-ink-2">Name <span class="font-normal text-ink-4">(optional)</span></label>
              <input id="tr-title" v-model="title" maxlength="140" class="sp-field" placeholder="Weekly ops sync">
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <p class="mb-1.5 text-[12px] font-medium text-ink-2">Recorded in</p>
                <UiPicker :model-value="[platform]" :options="PLATFORMS" single variant="field" label="Recorded in" @update:model-value="(v) => (platform = v[0] ?? 'other')" />
              </div>
              <div>
                <label for="tr-when" class="mb-1.5 block text-[12px] font-medium text-ink-2">Began <span class="font-normal text-ink-4">(optional)</span></label>
                <input id="tr-when" v-model="startedAt" type="datetime-local" :max="nowLocal()" class="sp-field tabular-nums" aria-describedby="tr-when-hint">
                <p id="tr-when-hint" class="mt-1.5 text-[12px] text-ink-4">Leave empty if it has just ended.</p>
              </div>
            </div>
            <label class="flex items-start gap-2.5 text-[13px]/5 text-ink-1">
              <input v-model="consent" type="checkbox" required class="mt-[3px] size-3.5 shrink-0 accent-[var(--accent)]">
              <span>Everyone in this meeting knew it was being recorded and transcribed, and any consent the law or our policies require was given.</span>
            </label>
            <p v-if="error" role="alert" class="rounded-[8px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{{ error }}</p>
          </div>
          <div class="sp-card-foot flex justify-end gap-2">
            <DialogClose as-child><UiButton>Cancel</UiButton></DialogClose>
            <UiButton variant="primary" type="submit" :disabled="!preview?.ok || !consent || busy || reading">{{ busy ? 'Adding…' : 'Add transcript' }}</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
