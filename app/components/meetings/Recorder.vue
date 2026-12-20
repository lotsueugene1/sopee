<script setup lang="ts">
import { Circle, Mic, Square } from 'lucide-vue-next'

/**
 * Records a meeting in the browser: the microphone, and in Chrome also the sound of a tab the
 * person shares (a call in Google Meet, or Zoom or Teams on the web), mixed into one recording.
 * Emits it as a file when they stop; the dialog uploads it like a chosen recording.
 */
const { consented } = defineProps<{ consented: boolean }>()
const emit = defineEmits<{ recorded: [file: File, startedAt: string, ms: number]; recording: [on: boolean] }>()

/** Transcribe reads at most four hours */
const MAX_MS = 4 * 3600_000
// What the browser can record, in the order Sopee prefers; each is a format Transcribe reads
const TYPES = [['audio/webm;codecs=opus', 'webm'], ['audio/ogg;codecs=opus', 'ogg'], ['audio/mp4', 'm4a'], ['audio/webm', 'webm']] as const

const supported = ref(false)
const tabSound = ref(false)
const canShareTab = ref(false)
const state = ref<'idle' | 'starting' | 'recording'>('idle')
const elapsed = ref(0)
const level = ref(0)
const error = ref<string | null>(null)

let recorder: MediaRecorder | null = null
let streams: MediaStream[] = []
let audio: AudioContext | null = null
let chunks: Blob[] = []
let startedAt = 0
let tick: ReturnType<typeof setInterval> | undefined
let frame = 0

onMounted(() => {
  supported.value = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && TYPES.some(([t]) => MediaRecorder.isTypeSupported(t))
  // Only Chromium browsers share a tab's sound, and phones can't share a screen at all
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[]; mobile?: boolean } }).userAgentData
  canShareTab.value = !!navigator.mediaDevices?.getDisplayMedia && !!brands?.brands?.some((b) => /Chromium/.test(b.brand)) && !brands.mobile
})

function release() {
  clearInterval(tick)
  cancelAnimationFrame(frame)
  for (const s of streams) for (const t of s.getTracks()) t.stop()
  streams = []
  void audio?.close()
  audio = null
  level.value = 0
}

async function start() {
  if (state.value !== 'idle' || !consented) return
  error.value = null
  state.value = 'starting'
  try {
    // The tab first: choosing it is the step people most often cancel
    let tab: MediaStream | null = null
    if (tabSound.value) {
      try {
        tab = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      } catch {
        throw new Error('No tab was shared. Choose the tab with the call, or record your microphone only.')
      }
      streams.push(tab)
      if (!tab.getAudioTracks().length) throw new Error('That tab’s sound wasn’t shared. Choose the tab again and switch on “Also share tab audio”.')
    }
    let mic: MediaStream
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      throw new Error('Sopee can’t use your microphone. Allow it for this site in your browser’s settings, then try again.')
    }
    streams.push(mic)

    // One track for the recorder: the microphone and the tab's sound together
    audio = new AudioContext()
    const mix = audio.createMediaStreamDestination()
    const meter = audio.createAnalyser()
    meter.fftSize = 512
    for (const s of [mic, tab]) {
      if (!s) continue
      const source = audio.createMediaStreamSource(new MediaStream(s.getAudioTracks()))
      source.connect(mix)
      source.connect(meter)
    }
    const samples = new Uint8Array(meter.fftSize)
    const measure = () => {
      meter.getByteTimeDomainData(samples)
      let sum = 0
      for (const v of samples) sum += ((v - 128) / 128) ** 2
      level.value = Math.min(1, Math.sqrt(sum / samples.length) * 4)
      frame = requestAnimationFrame(measure)
    }
    measure()
    // Sharing stopped from the browser's own bar ends the recording, keeping what was recorded
    tab?.getVideoTracks()[0]?.addEventListener('ended', () => stop())

    const [type] = TYPES.find(([t]) => MediaRecorder.isTypeSupported(t))!
    recorder = new MediaRecorder(mix.stream, { mimeType: type, audioBitsPerSecond: 48_000 })
    chunks = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    recorder.onstop = finish
    recorder.start(1000)
    startedAt = Date.now()
    elapsed.value = 0
    tick = setInterval(() => {
      elapsed.value = Date.now() - startedAt
      if (elapsed.value >= MAX_MS) stop()
    }, 250)
    state.value = 'recording'
    emit('recording', true)
  } catch (e) {
    release()
    state.value = 'idle'
    error.value = e instanceof Error ? e.message : 'The recording couldn’t start.'
  }
}

function stop() {
  if (recorder?.state === 'recording') recorder.stop()
}

function finish() {
  const ms = Date.now() - startedAt
  const type = recorder?.mimeType ?? 'audio/webm'
  const ext = TYPES.find(([t]) => t === type)?.[1] ?? (type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm')
  recorder = null
  release()
  state.value = 'idle'
  emit('recording', false)
  if (!chunks.length) {
    error.value = 'Nothing was recorded. Try again.'
    return
  }
  const when = new Date(startedAt)
  const name = `Meeting ${when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.${ext}`
  emit('recorded', new File(chunks, name, { type: type.split(';')[0] }), when.toISOString(), ms)
  chunks = []
}

/** Stops and throws the recording away (the dialog closing) */
function discard() {
  if (recorder) {
    recorder.onstop = null
    recorder.stop()
    recorder = null
  }
  chunks = []
  release()
  if (state.value === 'recording') emit('recording', false)
  state.value = 'idle'
}
defineExpose({ discard })
onBeforeUnmount(discard)

const clock = computed(() => {
  const s = Math.floor(elapsed.value / 1000)
  const hh = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`
})
</script>

<template>
  <div v-if="supported" class="rounded-lg px-3 py-2.5 ring-[0.5px] ring-line-field">
    <div v-if="state === 'recording'" class="flex items-center gap-3" role="status" aria-live="polite">
      <span class="flex items-center gap-1.5 text-[13px] font-medium text-bad"><Circle class="size-2.5 animate-pulse fill-current" aria-hidden="true" /> Recording</span>
      <span class="font-mono text-[13px] text-ink-1 tabular-nums" aria-label="Recorded so far">{{ clock }}</span>
      <UiMeter :value="level" label="Sound level" class="min-w-0 flex-1" />
      <UiButton size="sm" @click="stop"><Square class="fill-current" aria-hidden="true" /> Stop</UiButton>
    </div>
    <div v-else class="flex flex-col gap-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-[12.5px]/5 text-ink-2">Or record it here as it happens.</p>
        <UiButton size="sm" :disabled="!consented || state === 'starting'" @click="start"><Mic aria-hidden="true" /> {{ state === 'starting' ? 'Starting…' : 'Record now' }}</UiButton>
      </div>
      <label v-if="canShareTab" class="flex items-start gap-2 text-[12.5px]/5 text-ink-2">
        <input v-model="tabSound" type="checkbox" class="mt-[3px] size-3.5 shrink-0 accent-[var(--accent)]">
        <span>Also record the call’s sound from a Chrome tab, so everyone on the call is heard, not only you</span>
      </label>
      <p v-if="!consented" class="text-[12px] text-ink-4">Confirm below that everyone knows it’s being recorded, then start.</p>
    </div>
    <p v-if="error" role="alert" class="mt-2 text-[12px] text-bad">{{ error }}</p>
  </div>
</template>
