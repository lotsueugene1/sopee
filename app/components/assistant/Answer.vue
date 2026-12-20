<script setup lang="ts">
import {
  PhArrowBendDownRight, PhArrowClockwise, PhCaretRight, PhCheck, PhCircleNotch, PhCopy, PhThumbsDown, PhThumbsUp, PhWarningCircle, PhX,
} from '@phosphor-icons/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverAnchor } from 'reka-ui'
import { answerHtml, answerMarkdown, answerSources, type AnswerPart, type AssistantTurn, type FeedbackReason } from '~/utils/assistant'

/**
 * One answer: what the assistant looked up, its text with numbered sources, any drafted changes,
 * and what to do with it (copy, answer again, rate, ask a follow-up).
 */
const { turn, last = false } = defineProps<{ turn: AssistantTurn; last?: boolean }>()
const emit = defineEmits<{ ask: [text: string] }>()
const { retry, busy, confirm, regenerate, rate } = useAssistant()
const { canEdit } = useSopee()

type ProposalPart = Extract<AnswerPart, { kind: 'proposal' }>

const sources = computed(() => answerSources(turn.parts))
const html = computed(() => answerHtml(turn.parts, turn.id, sources.value))
const streaming = computed(() => turn.status === 'streaming')

const steps = computed(() => turn.parts.filter((p) => p.kind === 'tool') as Extract<AnswerPart, { kind: 'tool' }>[])
const proposals = computed(() => turn.parts.filter((p) => p.kind === 'proposal') as ProposalPart[])
const open = computed(() => proposals.value.filter((p) => p.state === 'open'))
const showSteps = ref(false)
const writing = computed(() => streaming.value && !turn.parts.some((p) => p.kind === 'text' && p.text.trim()))
const finished = computed(() => turn.status === 'done' || turn.status === 'stopped')

const seconds = (ms?: number) => (ms === undefined ? '' : ms < 1000 ? '<1s' : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`)
const stepsSummary = computed(() => {
  const n = steps.value.length
  const failed = steps.value.filter((s) => s.state === 'failed').length
  return `${n} lookup${n === 1 ? '' : 's'}${failed ? `, ${failed} failed` : ''}${turn.ms !== undefined ? ` · ${seconds(turn.ms)}` : ''}`
})

async function createAll() {
  for (const p of open.value) await confirm(p)
}

// ── actions ──────────────────────────────────────────────────────────────────────────────────
const copied = ref(false)
async function copy() {
  await navigator.clipboard.writeText(answerMarkdown(turn.parts, location.origin, sources.value))
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

const REASONS: { key: FeedbackReason; label: string }[] = [
  { key: 'wrong', label: 'Wrong or made up' },
  { key: 'missing_source', label: 'Missed a document' },
  { key: 'incomplete', label: 'Incomplete' },
  { key: 'not_helpful', label: 'Not helpful' },
  { key: 'other', label: 'Something else' },
]
const askWhy = ref(false)
const reason = ref<FeedbackReason | undefined>()
const comment = ref('')
const thanked = ref(false)

async function thumbs(rating: 1 | -1) {
  const clearing = turn.feedback?.rating === rating
  await rate(turn, rating)
  askWhy.value = rating === -1 && !clearing
  reason.value = undefined
  comment.value = ''
  if (rating === 1 && !clearing) thank()
}
async function sendWhy() {
  await rate(turn, -1, { reason: reason.value ?? 'other', comment: comment.value.trim() || undefined })
  askWhy.value = false
  thank()
}
function thank() {
  thanked.value = true
  setTimeout(() => (thanked.value = false), 2000)
}

/** Links inside the answer open in the app, not as a page load */
function onClick(e: MouseEvent) {
  const a = (e.target as HTMLElement).closest('a')
  const href = a?.getAttribute('href') ?? ''
  if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey) return
  if (href.startsWith('#src-')) {
    e.preventDefault()
    const el = document.getElementById(href.slice(1))
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    el?.classList.add('sp-flash')
    setTimeout(() => el?.classList.remove('sp-flash'), 1200)
  } else if (href.startsWith('/')) {
    e.preventDefault()
    navigateTo(href)
  }
}
</script>

<template>
  <div class="group flex flex-col gap-3">
    <div v-if="steps.length" class="flex flex-col gap-1">
      <button
        v-if="!streaming" type="button" class="flex w-fit cursor-pointer items-center gap-1 text-[12px]/4 text-ink-4 hover:text-ink-2"
        :aria-expanded="showSteps" @click="showSteps = !showSteps"
      >
        <PhCaretRight :size="11" weight="bold" class="transition-transform motion-reduce:transition-none" :class="showSteps && 'rotate-90'" aria-hidden="true" />
        {{ stepsSummary }}
      </button>
      <ul v-if="streaming || showSteps" class="flex flex-col gap-1" :class="!streaming && 'border-l-[0.5px] border-line pl-3 ml-[5px]'" aria-label="What Sopee Agent looked up">
        <li v-for="s in steps" :key="s.id" class="flex items-center gap-2 text-[12px]/4 text-ink-4">
          <PhCircleNotch v-if="s.state === 'running'" :size="12" class="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <PhCheck v-else-if="s.state === 'ok'" :size="12" weight="bold" class="shrink-0 text-ink-5" aria-hidden="true" />
          <PhX v-else :size="12" weight="bold" class="shrink-0 text-bad" aria-hidden="true" />
          <span class="truncate">{{ s.label }}</span>
          <span v-if="s.state === 'failed'" class="sr-only">(failed)</span>
        </li>
      </ul>
    </div>

    <p v-if="writing" class="flex items-center gap-2 text-[13px] text-ink-4" aria-live="polite">
      <PhCircleNotch :size="13" class="animate-spin motion-reduce:animate-none" aria-hidden="true" /> {{ steps.length ? 'Reading' : 'Thinking' }}…
    </p>

    <!-- eslint-disable-next-line vue/no-v-html -- rendered by renderMarkdown: raw HTML escaped, links restricted -->
    <div v-if="html.trim()" class="sp-prose sp-answer [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" :data-streaming="streaming || undefined" @click="onClick" v-html="html" />

    <ol v-if="sources.length" class="flex flex-col gap-1.5 border-t-[0.5px] border-line pt-2.5" aria-label="Sources">
      <li v-for="s in sources" :id="`src-${turn.id}-${s.n}`" :key="s.n" class="-mx-1.5 flex gap-2 rounded-[6px] px-1.5 py-0.5 text-[12px]/5 transition-colors">
        <span class="mt-px flex h-4 min-w-4 shrink-0 items-center justify-center rounded-[4px] bg-surface-chip px-1 font-mono text-[10.5px] text-ink-3">{{ s.n }}</span>
        <div class="min-w-0">
          <NuxtLink :to="s.source" :target="/^https?:/.test(s.source) ? '_blank' : undefined" class="font-medium text-ink-2 hover:text-ink-1 hover:underline">{{ s.title }}</NuxtLink>
          <p v-for="(q, i) in s.quotes.slice(0, 2)" :key="i" class="line-clamp-2 text-ink-4">“{{ q }}”</p>
        </div>
      </li>
    </ol>

    <div v-if="proposals.length" class="flex flex-col gap-2.5">
      <div v-if="open.length > 1 && canEdit" class="flex items-center gap-2">
        <span class="text-[12.5px] text-ink-3">{{ open.length }} drafted changes</span>
        <UiButton size="sm" @click="createAll">Create all {{ open.length }}</UiButton>
      </div>
      <AssistantProposalCard v-for="p in proposals" :key="p.proposal.id" :part="p" />
    </div>

    <p v-if="turn.notice" class="text-[12.5px] text-ink-4">{{ turn.notice }}</p>
    <p v-if="turn.status === 'stopped'" class="text-[12.5px] text-ink-4">Stopped.</p>
    <div v-if="turn.status === 'error'" class="flex flex-wrap items-center gap-2 rounded-[8px] border-[0.5px] border-line bg-surface-canvas px-3 py-2" role="alert">
      <PhWarningCircle :size="15" weight="fill" class="shrink-0 text-bad" aria-hidden="true" />
      <span class="min-w-0 flex-1 text-[12.5px]/5 text-ink-2">{{ turn.error }}</span>
      <UiButton v-if="turn.retry" size="sm" :disabled="busy" @click="retry(turn)"><PhArrowClockwise aria-hidden="true" /> Try again</UiButton>
    </div>

    <PopoverRoot v-if="finished" v-model:open="askWhy">
      <PopoverAnchor as-child>
        <div class="-ml-1.5 flex items-center gap-0.5" :class="!last && 'opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100'">
          <button type="button" class="sp-assist-act" :aria-label="copied ? 'Copied' : 'Copy answer'" :title="copied ? 'Copied' : 'Copy with sources'" @click="copy">
            <PhCheck v-if="copied" :size="14" aria-hidden="true" /><PhCopy v-else :size="14" aria-hidden="true" />
          </button>
          <button v-if="last" type="button" class="sp-assist-act" aria-label="Answer again" title="Answer again" :disabled="busy" @click="regenerate(turn)">
            <PhArrowClockwise :size="14" aria-hidden="true" />
          </button>
          <button type="button" class="sp-assist-act" :aria-pressed="turn.feedback?.rating === 1" aria-label="Good answer" title="Good answer" @click="thumbs(1)">
            <PhThumbsUp :size="14" :weight="turn.feedback?.rating === 1 ? 'fill' : 'regular'" aria-hidden="true" />
          </button>
          <button type="button" class="sp-assist-act" :aria-pressed="turn.feedback?.rating === -1" aria-label="Bad answer" title="Bad answer" @click="thumbs(-1)">
            <PhThumbsDown :size="14" :weight="turn.feedback?.rating === -1 ? 'fill' : 'regular'" aria-hidden="true" />
          </button>
          <span v-if="thanked" class="ml-1 text-[12px] text-ink-4" role="status">Thanks for the feedback</span>
        </div>
      </PopoverAnchor>
      <PopoverPortal>
        <PopoverContent side="bottom" align="start" :side-offset="6" class="z-50 w-[320px] rounded-[10px] bg-surface-card p-3 shadow-pop ring-[0.5px] ring-line-card">
          <form @submit.prevent="sendWhy">
            <p class="text-[13px] font-medium text-ink-1">What was wrong?</p>
            <div class="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reason">
              <button
                v-for="r in REASONS" :key="r.key" type="button" role="radio" :aria-checked="reason === r.key"
                class="cursor-pointer rounded-full border-[0.5px] px-2.5 py-1 text-[12px] transition-colors"
                :class="reason === r.key ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line-card text-ink-2 hover:border-line-strong'"
                @click="reason = r.key"
              >{{ r.label }}</button>
            </div>
            <label for="feedback-comment" class="sr-only">More detail</label>
            <textarea id="feedback-comment" v-model="comment" rows="2" maxlength="2000" placeholder="More detail (optional)" class="mt-2.5 w-full resize-none rounded-[8px] border-[0.5px] border-line-field bg-surface-field px-2.5 py-1.5 text-[12.5px] text-ink-1 outline-none placeholder:text-ink-5 focus:border-line-strong" />
            <p class="mt-1 text-[11.5px]/4 text-ink-4">Sends your rating and comment, and which documents it cited. Not the question or the answer.</p>
            <div class="mt-2.5 flex justify-end gap-2">
              <UiButton size="sm" @click="askWhy = false">Skip</UiButton>
              <UiButton size="sm" variant="primary" type="submit" :disabled="!reason && !comment.trim()">Send</UiButton>
            </div>
          </form>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>

    <ul v-if="last && turn.status === 'done' && turn.followUps?.length && !busy" class="flex flex-col items-start gap-1.5" aria-label="Ask next">
      <li v-for="f in turn.followUps" :key="f">
        <button type="button" class="flex cursor-pointer items-start gap-1.5 rounded-[8px] border-[0.5px] border-line-card bg-surface-card px-2.5 py-1.5 text-left text-[12.5px]/5 text-ink-2 shadow-tile transition-colors hover:border-line-strong hover:text-ink-1" @click="emit('ask', f)">
          <PhArrowBendDownRight :size="13" class="mt-[3px] shrink-0 text-ink-4" aria-hidden="true" />
          {{ f }}
        </button>
      </li>
    </ul>
  </div>
</template>
