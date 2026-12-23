<script setup lang="ts">
import { FileAudio, FileUp, LoaderCircle } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { AUDIO_ACCEPT, AUDIO_MAX_BYTES, PLATFORM_LABEL, audioFormat, durationLabel, parseTranscript, transcriptToMessages, transcriptTooLong } from '#shared/meetings'
import { DEMO_SAMPLE_TRANSCRIPT } from '#shared/demo'

/**
 * Adds a meeting someone has: a transcript saved from their meeting app (a file or pasted text),
 * or, where this Sopee is set up for it, the recording itself, which Amazon Transcribe turns into
 * text. Either way: a name, when it was, and consent. In the demo, a sample transcript is one click
 * away; `sample` opens with it filled in.
 */
const open = defineModel<boolean>('open', { default: false })
const { sample = false } = defineProps<{ sample?: boolean }>()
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
const source = ref<'transcript' | 'recording'>('transcript')
const canRecord = ref(false)
const recording = ref<File | null>(null)
const recordingLength = ref<number | null>(null)
const uploaded = ref<number | null>(null)
/** Recording in the browser right now */
const live = ref(false)
/** The recording was made here, so "Began" came from it */
const madeHere = ref(false)
let stop: AbortController | null = null
watch(open, (v) => {
  if (!v) {
    stop?.abort()
    return
  }
  void sopee.recordingsAvailable().then((ok) => (canRecord.value = ok))
  source.value = 'transcript'
  recording.value = null
  recordingLength.value = null
  uploaded.value = null
  madeHere.value = false
  text.value = ''
  title.value = ''
  platform.value = 'other'
  startedAt.value = ''
  consent.value = false
  fileName.value = null
  error.value = null
  if (sample && demo.value) useSample()
})

/** The demo workspace, where a sample transcript is offered */
const demo = computed(() => !!sopee.org.value.sampleBefore)
function useSample() {
  source.value = 'transcript'
  text.value = DEMO_SAMPLE_TRANSCRIPT.text
  title.value = DEMO_SAMPLE_TRANSCRIPT.title
  fileName.value = null
  error.value = null
}

const SOURCES = [
  { value: 'transcript', label: 'Transcript', hint: 'Paste it, or choose a caption, text or Word file' },
  { value: 'recording', label: 'Recording', hint: 'A file, or record it here; Amazon Transcribe writes the transcript' },
] as const

const PLATFORMS = (['zoom', 'google_meet', 'teams', 'other'] as const).map((v) => ({ value: v, label: v === 'other' ? 'In person or another app' : PLATFORM_LABEL[v] }))

async function read(file: File | undefined) {
  if (!file) return
  reading.value = true
  error.value = null
  try {
    text.value = await transcriptText(file)
    fileName.value = file.name
    nameFrom(file)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'That file couldn’t be read.'
  } finally {
    reading.value = false
  }
}

function nameFrom(file: File) {
  if (!title.value) title.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 140)
}

const localTime = (iso: string) => {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

/** A recording made here: kept like a chosen file, and it began when the recording did */
function recorded(file: File, began: string, ms: number) {
  error.value = null
  recording.value = file
  recordingLength.value = ms
  startedAt.value = localTime(began)
  madeHere.value = true
}

// Nothing recorded or uploading is lost by closing the page without meaning to
const warnBeforeLeaving = (e: BeforeUnloadEvent) => e.preventDefault()
watch(() => live.value || (busy.value && source.value === 'recording'), (on) => {
  if (on) window.addEventListener('beforeunload', warnBeforeLeaving)
  else window.removeEventListener('beforeunload', warnBeforeLeaving)
})
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeLeaving))
/** While recording, only Cancel closes the dialog (it throws the recording away) */
const holdOpen = (e: Event) => live.value && e.preventDefault()

function chooseRecording(file: File | undefined) {
  if (!file) return
  error.value = null
  if (!audioFormat(file.name, file.type)) {
    error.value = 'Sopee can transcribe MP3, M4A, MP4, WAV, FLAC, OGG, WebM and AMR recordings.'
    return
  }
  if (file.size > AUDIO_MAX_BYTES) {
    error.value = `That recording is larger than ${AUDIO_MAX_BYTES / 1024 / 1024} MB. Save it as an MP3 or M4A, or split it into parts.`
    return
  }
  recording.value = file
  recordingLength.value = null
  if (madeHere.value) startedAt.value = ''
  madeHere.value = false
  nameFrom(file)
  // How long it is, when the browser can tell
  const probe = document.createElement('audio')
  probe.preload = 'metadata'
  probe.src = URL.createObjectURL(file)
  probe.onloadedmetadata = () => {
    if (Number.isFinite(probe.duration) && probe.duration > 0) recordingLength.value = probe.duration * 1000
    URL.revokeObjectURL(probe.src)
  }
  probe.onerror = () => URL.revokeObjectURL(probe.src)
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

const ready = computed(() => consent.value && !live.value && (source.value === 'recording' ? !!recording.value : !!preview.value?.ok))

async function submit() {
  if (!ready.value || busy.value) return
  busy.value = true
  error.value = null
  if (source.value === 'recording') {
    stop = new AbortController()
    uploaded.value = 0
    const r = await sopee.addRecording(recording.value!, {
      title: title.value.trim(), platform: platform.value, consent: consent.value,
      startedAt: startedAt.value ? new Date(startedAt.value).toISOString() : undefined,
    }, (share) => (uploaded.value = share), stop.signal)
    busy.value = false
    uploaded.value = null
    stop = null
    if (r.error) {
      error.value = r.error
      return
    }
    open.value = false
    if (r.id) emit('added', r.id)
    return
  }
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
      <DialogContent @escape-key-down="holdOpen" @pointer-down-outside="holdOpen" @interact-outside="holdOpen" class="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-surface-card shadow-pop ring-[0.5px] ring-line-card">
        <form @submit.prevent="submit">
          <div class="sp-card-row">
            <DialogTitle class="text-[15px] font-semibold text-ink-1">{{ canRecord ? 'Add a recording or transcript' : 'Add a transcript' }}</DialogTitle>
            <DialogDescription class="mt-0.5 text-[12px] text-ink-4">
              {{ canRecord ? 'A transcript or recording from Zoom, Google Meet, Teams or another app.' : 'One saved from Zoom, Google Meet, Teams or another app.' }} Sopee reads it for decisions, as it does a meeting the notetaker recorded.
            </DialogDescription>
          </div>
          <div class="flex flex-col gap-4 p-4">
            <div v-if="canRecord" class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="What you have">
              <label v-for="o in SOURCES" :key="o.value" class="flex cursor-pointer gap-2.5 rounded-lg p-3 ring-[0.5px] ring-line-field hover:bg-surface-hover has-[:checked]:bg-accent-soft has-[:checked]:ring-accent-line" :class="(busy || live) && 'pointer-events-none opacity-60'">
                <input v-model="source" type="radio" name="tr-source" :value="o.value" :disabled="busy || live" class="mt-0.5 accent-[var(--accent)]">
                <span>
                  <span class="block text-[13px] font-medium text-ink-1">{{ o.label }}</span>
                  <span class="block text-[12px]/4 text-ink-4">{{ o.hint }}</span>
                </span>
              </label>
            </div>
            <div v-if="source === 'recording'">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <p id="tr-rec-label" class="text-[12px] font-medium text-ink-2">Recording</p>
                <label class="sp-btn sp-btn-sm cursor-pointer" :class="(busy || live) && 'pointer-events-none opacity-60'">
                  <FileAudio aria-hidden="true" /> {{ recording ? 'Choose another' : 'Choose a recording' }}
                  <input type="file" :accept="AUDIO_ACCEPT" class="sr-only" aria-labelledby="tr-rec-label" :disabled="busy || live" @change="chooseRecording(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''">
                </label>
              </div>
              <div v-if="recording" class="rounded-lg px-3 py-2.5 ring-[0.5px] ring-line-field">
                <p class="truncate text-[13px] text-ink-1">{{ recording.name }}</p>
                <p class="text-[12px] text-ink-4 tabular-nums">{{ fileSize(recording.size) }}<template v-if="recordingLength"> · {{ durationLabel(recordingLength) }}</template></p>
                <template v-if="uploaded != null">
                  <UiMeter :value="uploaded" label="Uploaded" class="mt-2" />
                  <p class="mt-1 text-[12px] text-ink-4 tabular-nums" aria-live="polite">{{ uploaded < 1 ? `Uploading… ${Math.floor(uploaded * 100)}%` : 'Uploaded. Starting the transcription…' }}</p>
                </template>
              </div>
              <MeetingsRecorder v-if="!busy" :consented="consent" class="mt-2" @recorded="recorded" @recording="(on) => (live = on)" />
              <p class="mt-1.5 text-[12px] text-ink-4">MP3, M4A, MP4, WAV, FLAC, OGG, WebM or AMR, up to {{ AUDIO_MAX_BYTES / 1024 / 1024 }} MB. Amazon Transcribe writes the transcript and tells the voices apart as Speaker 1, Speaker 2; Sopee deletes the recording once it has the text.</p>
            </div>
            <div v-else>
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <label for="tr-text" class="text-[12px] font-medium text-ink-2">Transcript</label>
                <span class="flex-1" />
                <button v-if="demo" type="button" class="sp-btn sp-btn-sm" data-testid="use-sample" @click="useSample">Use a sample</button>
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
            <DialogClose as-child><UiButton>{{ live ? 'Discard recording' : 'Cancel' }}</UiButton></DialogClose>
            <UiButton v-if="source === 'recording'" variant="primary" type="submit" :disabled="!ready || busy">{{ busy ? 'Uploading…' : 'Upload and transcribe' }}</UiButton>
            <UiButton v-else variant="primary" type="submit" :disabled="!ready || busy || reading">{{ busy ? 'Adding…' : 'Add transcript' }}</UiButton>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
