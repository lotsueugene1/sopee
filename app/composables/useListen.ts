import type { PickerOption } from '~/components/ui/Picker.vue'

export const LISTEN_RATES = [0.5, 0.8, 1, 1.2, 1.5, 2] as const
const STORE = 'sopee:listen'
const HIGHLIGHT = 'sopee-listen'
const SKIP = 'pre, table, img, .sp-video, button, svg, [aria-hidden="true"], .sr-only, [data-listen-skip]'
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, dt, dd, figcaption, .sp-callout-title'

interface Sentence { text: string; range: Range; block: Element }

/** Sentences of the text in `roots`, in reading order, each with the range it covers on the page */
export function sentencesIn(roots: Element[], lang: string): Sentence[] {
  const blocks = new Map<Element, Text[]>()
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement?.closest(SKIP) || !n.textContent?.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const block = n.parentElement!.closest(BLOCK) ?? n.parentElement!
      if (!blocks.has(block)) blocks.set(block, [])
      blocks.get(block)!.push(n)
    }
  }
  const segmenter = new Intl.Segmenter(lang, { granularity: 'sentence' })
  const out: Sentence[] = []
  for (const [block, nodes] of blocks) {
    const starts: number[] = []
    let text = ''
    for (const n of nodes) {
      starts.push(text.length)
      text += n.data
    }
    const at = (offset: number): [Text, number] => {
      let i = starts.length - 1
      while (i > 0 && starts[i]! > offset) i--
      return [nodes[i]!, Math.min(offset - starts[i]!, nodes[i]!.data.length)]
    }
    for (const s of segmenter.segment(text)) {
      const spoken = s.segment.trim()
      if (!/[\p{L}\p{N}]/u.test(spoken)) continue
      const from = s.index + s.segment.indexOf(spoken)
      const range = document.createRange()
      range.setStart(...at(from))
      range.setEnd(...at(from + spoken.length))
      out.push({ text: spoken, range, block })
    }
  }
  return out
}

const sameLanguage = (voice: SpeechSynthesisVoice, lang: string) => voice.lang.slice(0, 2).toLowerCase() === lang.slice(0, 2).toLowerCase()

/** Reads the text in `roots` aloud with the device's voices, a sentence at a time */
export function useListen(roots: () => Element[]) {
  const supported = import.meta.client && 'speechSynthesis' in window && typeof Intl.Segmenter === 'function'
  const open = ref(false)
  const playing = ref(false)
  const index = ref(0)
  const total = ref(0)
  const error = ref<string | null>(null)
  const rate = ref<number>(1)
  const voiceURI = ref<string | null>(null)
  const allVoices = shallowRef<SpeechSynthesisVoice[]>([])
  const lang = import.meta.client ? document.documentElement.lang || 'en' : 'en'

  let sentences: Sentence[] = []
  let turn = 0
  let following = true

  const voices = computed(() => {
    const own = allVoices.value.filter((v) => sameLanguage(v, lang))
    return [...own.filter((v) => v.default), ...own.filter((v) => !v.default)]
  })
  const voice = computed(() => voices.value.find((v) => v.voiceURI === voiceURI.value) ?? voices.value[0] ?? null)
  const voiceOptions = computed<PickerOption[]>(() => voices.value.map((v) => ({ value: v.voiceURI, label: v.name })))

  function loadVoices() {
    allVoices.value = window.speechSynthesis.getVoices()
  }
  function remember() {
    localStorage.setItem(STORE, JSON.stringify({ rate: rate.value, voice: voiceURI.value }))
  }

  function highlight(s: Sentence | undefined) {
    if (!('highlights' in CSS)) return
    if (!s) return void CSS.highlights.delete(HIGHLIGHT)
    CSS.highlights.set(HIGHLIGHT, new Highlight(s.range))
    if (!following) return
    const box = s.block.getBoundingClientRect()
    if (box.top < 80 || box.bottom > window.innerHeight - 120) {
      s.block.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }

  function speak(i: number) {
    const mine = ++turn
    window.speechSynthesis.cancel()
    const s = sentences[i]
    if (!s) return finish()
    index.value = i
    playing.value = true
    error.value = null
    highlight(s)
    const u = new SpeechSynthesisUtterance(s.text)
    u.lang = voice.value?.lang ?? lang
    if (voice.value) u.voice = voice.value
    u.rate = rate.value
    u.onend = () => mine === turn && speak(i + 1)
    u.onerror = (e) => {
      if (mine !== turn || e.error === 'interrupted' || e.error === 'canceled') return
      turn++
      playing.value = false
      error.value = 'Your browser couldn’t read this aloud. Try another voice, or another browser.'
    }
    window.speechSynthesis.speak(u)
  }

  function finish() {
    turn++
    playing.value = false
    index.value = 0
    highlight(undefined)
  }

  function stopFollowing() {
    following = false
  }
  function onKey(e: KeyboardEvent) {
    if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key) && !(e.target as HTMLElement | null)?.closest('input, textarea, button, [role="listbox"], [contenteditable="true"]')) stopFollowing()
  }

  function start() {
    sentences = sentencesIn(roots(), lang)
    total.value = sentences.length
    following = true
    open.value = true
    if (sentences.length) speak(0)
    else error.value = 'There’s no text here to read aloud.'
  }
  function pause() {
    turn++
    window.speechSynthesis.cancel()
    playing.value = false
  }
  const toggle = () => (playing.value ? pause() : speak(index.value))
  function step(by: number) {
    const i = Math.max(0, Math.min(total.value - 1, index.value + by))
    if (playing.value) speak(i)
    else {
      index.value = i
      highlight(sentences[i])
    }
  }
  function setRate(r: number) {
    rate.value = r
    remember()
    if (playing.value) speak(index.value)
  }
  function setVoice(uri: string) {
    voiceURI.value = uri
    remember()
    if (playing.value) speak(index.value)
  }
  function close() {
    turn++
    if (supported) window.speechSynthesis.cancel()
    playing.value = false
    open.value = false
    error.value = null
    sentences = []
    highlight(undefined)
  }

  if (supported) {
    onMounted(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as { rate?: number; voice?: string | null }
        if (LISTEN_RATES.includes(saved.rate as (typeof LISTEN_RATES)[number])) rate.value = saved.rate!
        voiceURI.value = saved.voice ?? null
      } catch {}
      loadVoices()
      window.speechSynthesis.addEventListener('voiceschanged', loadVoices)
      window.addEventListener('wheel', stopFollowing, { passive: true })
      window.addEventListener('touchmove', stopFollowing, { passive: true })
      window.addEventListener('keydown', onKey)
    })
    onBeforeUnmount(() => {
      close()
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices)
      window.removeEventListener('wheel', stopFollowing)
      window.removeEventListener('touchmove', stopFollowing)
      window.removeEventListener('keydown', onKey)
    })
  }

  return { supported, open, playing, index, total, error, rate, voice, voiceOptions, start, toggle, step, setRate, setVoice, close }
}
