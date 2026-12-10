<script setup lang="ts">
import { PhArrowUp, PhAt, PhBookOpenText, PhChatCircleDots, PhGitPullRequest, PhLightning, PhStop, PhX } from '@phosphor-icons/vue'
import type { Component } from 'vue'
import { ASSISTANT_LIMITS, type AssistantContextItem } from '#shared/assistant'

/*
 * Where questions are typed. "@" attaches a document, decision or change request (the assistant
 * is told what each one is and how to read it); "/" at the start offers Sopee's common jobs as
 * ready-made requests. Enter sends, Shift+Enter starts a new line, Escape stops an answer.
 */
const text = defineModel<string>({ default: '' })
const context = defineModel<AssistantContextItem[]>('context', { default: () => [] })
const { answering = false, disabled = false } = defineProps<{ answering?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ send: []; stop: []; editLast: [] }>()

const { documents, decisions, revisions, canEdit } = useSopee()
const input = ref<HTMLTextAreaElement | null>(null)
const listId = useId()

type Kind = AssistantContextItem['kind']
const KIND: Record<Kind, { label: string; icon: Component }> = {
  document: { label: 'Documents', icon: PhBookOpenText },
  decision: { label: 'Decisions', icon: PhChatCircleDots },
  change_request: { label: 'Change requests', icon: PhGitPullRequest },
}

interface Command { key: string; label: string; hint: string; text: string; pick?: Kind; editors?: boolean }
const COMMANDS: Command[] = [
  { key: 'waiting', label: 'What’s waiting on me', hint: 'Reviews, approvals and documents to read', text: 'What’s waiting on me right now, most urgent first?' },
  { key: 'draft', label: 'Draft from a decision', hint: 'The SOP changes a decision calls for', text: 'Draft the changes this decision calls for.', pick: 'decision', editors: true },
  { key: 'impact', label: 'What a change would affect', hint: 'Other SOPs, teams and people', text: 'If we changed this, what else would need to change: other SOPs, teams, and who would need to read it again?', pick: 'document' },
  { key: 'acks', label: 'Who hasn’t read it', hint: 'Acknowledgments of the current version', text: 'Who hasn’t acknowledged the current version of this yet?', pick: 'document' },
  { key: 'review', label: 'Prepare a periodic review', hint: 'What’s out of date or inconsistent', text: 'Help me review this document: what’s out of date, unclear, or inconsistent with decisions made since it last changed?', pick: 'document' },
  { key: 'explain', label: 'Explain a change request', hint: 'What changes, why, and who’s left to approve', text: 'Explain this change request: what changes, why, and who still has to approve it.', pick: 'change_request' },
  { key: 'recent', label: 'What changed recently', hint: 'Published changes in the last 30 days', text: 'Summarize what changed in our SOPs in the last 30 days, and why.' },
  { key: 'conflicts', label: 'Find contradictions', hint: 'SOPs that disagree with each other', text: 'Do any of our SOPs contradict each other? Check the ones about ' },
]

// ── what's open: the @ picker or the / menu ──────────────────────────────────────────────────
const caret = ref(0)
const focused = ref(false)
/** A quick action that needs a document (or decision…) shows only those */
const kindFilter = ref<Kind | null>(null)
const dismissed = ref(false)
const active = ref(0)

const mention = computed(() => {
  const before = text.value.slice(0, caret.value)
  const m = /(^|\s)@([^\n@]{0,40})$/.exec(before)
  return m ? { start: before.length - m[2]!.length - 1, query: m[2]! } : null
})
const slash = computed(() => {
  const m = /^\/([a-z ]{0,30})$/i.exec(text.value)
  return m && caret.value === text.value.length ? m[1]!.trim().toLowerCase() : null
})

interface Option { key: string; group: string; icon: Component; label: string; hint?: string; run: () => void }

const pickOptions = computed<Option[]>(() => {
  const q = (mention.value?.query ?? '').trim().toLowerCase()
  const only = kindFilter.value
  const taken = new Set(context.value.map((c) => `${c.kind}:${c.ref}`))
  const all: (AssistantContextItem & { hint?: string })[] = [
    ...documents.value.filter((d) => d.status !== 'archived').map((d) => ({ kind: 'document' as const, id: d.id, ref: d.number, label: d.title, hint: d.number })),
    ...decisions.value.map((d) => ({ kind: 'decision' as const, id: d.id, ref: d.ref, label: d.summary, hint: d.ref })),
    ...revisions.value.map((r) => ({ kind: 'change_request' as const, id: r.id, ref: r.ref, label: r.title, hint: r.ref })),
  ]
  return all
    .filter((i) => (!only || i.kind === only) && !taken.has(`${i.kind}:${i.ref}`))
    .filter((i) => !q || `${i.ref} ${i.label}`.toLowerCase().includes(q))
    .slice(0, only ? 30 : 24)
    .map((i) => ({ key: `${i.kind}:${i.ref}`, group: KIND[i.kind].label, icon: KIND[i.kind].icon, label: i.label, hint: i.hint, run: () => attach(i) }))
})

const commandOptions = computed<Option[]>(() => {
  const q = slash.value ?? ''
  return COMMANDS
    .filter((c) => !c.editors || canEdit.value)
    .filter((c) => !q || `${c.key} ${c.label}`.toLowerCase().includes(q))
    .map((c) => ({ key: c.key, group: 'Quick actions', icon: PhLightning, label: c.label, hint: c.hint, run: () => runCommand(c) }))
})

const mode = computed<'pick' | 'command' | null>(() => {
  if (dismissed.value || !focused.value) return null
  if (mention.value) return 'pick'
  if (slash.value !== null) return 'command'
  return null
})
const options = computed(() => (mode.value === 'pick' ? pickOptions.value : mode.value === 'command' ? commandOptions.value : []))
const groups = computed(() => {
  const out: { group: string; items: { o: Option; i: number }[] }[] = []
  options.value.forEach((o, i) => {
    let g = out.find((x) => x.group === o.group)
    if (!g) out.push((g = { group: o.group, items: [] }))
    g.items.push({ o, i })
  })
  return out
})

watch([() => mention.value?.query, slash], () => (active.value = 0))
watch(text, () => {
  if (!text.value.includes('@') && !text.value.startsWith('/')) dismissed.value = false
})
// Leaving the "@" behind (deleting it, or attaching) ends a quick action's narrowing
watch(mention, (m) => { if (!m) kindFilter.value = null })

function attach(item: AssistantContextItem) {
  const m = mention.value
  let next = text.value
  if (m) {
    // Take the "@query" out of the text; the chip stands for it
    next = (next.slice(0, m.start) + next.slice(caret.value)).replace(/ +$/, ' ')
    set(next)
  }
  if (context.value.length < ASSISTANT_LIMITS.context) context.value = [...context.value, { kind: item.kind, id: item.id, ref: item.ref, label: item.label }]
  kindFilter.value = null
  focus(m ? Math.min(m.start, next.length) : undefined, next)
}

/** Sets the text; the model only reflects it once the parent re-renders, so callers use `value` */
function set(value: string) {
  text.value = value
  return value
}

/** Puts "@" at the caret, which opens the picker; what's typed next narrows it */
function insertAt() {
  const at = input.value?.selectionStart ?? text.value.length
  const pad = at > 0 && !/\s/.test(text.value[at - 1]!) ? ' ' : ''
  const next = set(`${text.value.slice(0, at)}${pad}@${text.value.slice(at)}`)
  dismissed.value = false
  focus(at + pad.length + 1, next)
}

function runCommand(c: Command) {
  const next = set(c.pick ? `${c.text} @` : c.text)
  dismissed.value = false
  kindFilter.value = c.pick ?? null
  focus(next.length, next)
}

function close() {
  dismissed.value = true
  kindFilter.value = null
}

function focus(at?: number, value?: string) {
  nextTick(() => {
    const el = input.value
    if (!el) return
    // The textarea may not show the new text yet: put it there, so the caret lands in it
    if (value !== undefined && el.value !== value) el.value = value
    el.focus()
    if (at !== undefined) el.setSelectionRange(at, at)
    caret.value = el.selectionStart
  })
}

function onInput() {
  caret.value = input.value?.selectionStart ?? text.value.length
}

function onKeydown(e: KeyboardEvent) {
  if (mode.value && options.value.length) {
    if (e.key === 'ArrowDown') { e.preventDefault(); active.value = (active.value + 1) % options.value.length; return }
    if (e.key === 'ArrowUp') { e.preventDefault(); active.value = (active.value - 1 + options.value.length) % options.value.length; return }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); options.value[active.value]?.run(); return }
  }
  if (e.key === 'Escape') {
    if (mode.value) { e.preventDefault(); close(); return }
    if (answering) { e.preventDefault(); emit('stop'); return }
  }
  if (e.key === 'Backspace' && !text.value && context.value.length && input.value?.selectionStart === 0) {
    context.value = context.value.slice(0, -1)
    return
  }
  if (e.key === 'ArrowUp' && !text.value) { emit('editLast'); return }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    if (!disabled && text.value.trim()) emit('send')
  }
}

// The composer grows with what's typed, up to a limit
watch(text, () => nextTick(() => {
  const el = input.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 200)}px`
}))

const placeholder = computed(() => {
  if (context.value.length === 1) return `Ask about ${context.value[0]!.ref}…`
  if (context.value.length) return 'Ask about these…'
  return 'Ask about a policy, a decision or a change. @ to attach, / for quick actions'
})

const activeId = computed(() => (mode.value && options.value[active.value] ? `${listId}-${active.value}` : undefined))
defineExpose({ focus })
</script>

<template>
  <div class="relative">
    <div
      v-if="mode && options.length"
      :id="listId" role="listbox" :aria-label="mode === 'pick' ? 'Attach' : 'Quick actions'"
      class="sp-scroll absolute inset-x-0 bottom-full z-20 mb-2 max-h-[min(340px,50vh)] rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card"
    >
      <div v-for="g in groups" :key="g.group">
        <p class="sp-label px-2.5 pt-2 pb-1">{{ g.group }}</p>
        <button
          v-for="{ o, i } in g.items" :id="`${listId}-${i}`" :key="o.key" type="button" role="option" :aria-selected="i === active"
          class="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px]"
          :class="i === active ? 'bg-surface-hover text-ink-1' : 'text-ink-2'"
          @mouseenter="active = i" @mousedown.prevent @click="o.run()"
        >
          <component :is="o.icon" :size="15" class="shrink-0 text-ink-4" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ o.label }}</span>
          <span v-if="o.hint" class="max-w-[45%] shrink-0 truncate text-[11.5px] text-ink-5" :class="mode === 'pick' && 'font-mono'">{{ o.hint }}</span>
        </button>
      </div>
    </div>
    <p v-else-if="mode === 'pick'" class="absolute inset-x-0 bottom-full z-20 mb-2 rounded-[10px] bg-surface-card px-3 py-2.5 text-[12.5px] text-ink-4 shadow-pop ring-[0.5px] ring-line-card">
      Nothing matches “{{ mention?.query }}”.
    </p>

    <div class="rounded-[12px] border-[0.5px] border-line-field bg-surface-field shadow-well focus-within:border-line-strong">
      <ul v-if="context.length" class="flex flex-wrap gap-1.5 px-2.5 pt-2" aria-label="Attached">
        <li v-for="(c, n) in context" :key="`${c.kind}:${c.ref}`" class="flex max-w-full items-center gap-1 rounded-[6px] bg-surface-chip py-0.5 pr-0.5 pl-1.5 text-[12px] text-ink-2">
          <component :is="KIND[c.kind].icon" :size="12" class="shrink-0 text-ink-4" aria-hidden="true" />
          <span class="font-mono text-[11px] text-ink-3">{{ c.ref }}</span>
          <span class="truncate">{{ c.label }}</span>
          <button type="button" class="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-ink-4 hover:bg-surface-hover hover:text-ink-1" :aria-label="`Remove ${c.ref}`" @click="context = context.filter((_, k) => k !== n)">
            <PhX :size="10" weight="bold" aria-hidden="true" />
          </button>
        </li>
      </ul>
      <div class="flex items-end gap-1.5 py-1.5 pr-1.5 pl-3">
        <label for="assistant-input" class="sr-only">Ask the assistant</label>
        <textarea
          id="assistant-input" ref="input" v-model="text" rows="1" :maxlength="ASSISTANT_LIMITS.message" :placeholder="placeholder"
          role="combobox" :aria-expanded="!!mode && options.length > 0" :aria-controls="listId" :aria-activedescendant="activeId" aria-autocomplete="list"
          class="max-h-[200px] min-h-6 flex-1 resize-none bg-transparent py-1 text-[13.5px]/5 text-ink-1 outline-none placeholder:text-ink-5"
          @input="onInput" @click="onInput" @keyup="onInput" @keydown="onKeydown" @focus="focused = true" @blur="focused = false"
        />
        <UiButton icon size="sm" variant="ghost" aria-label="Attach a document, decision or change request" title="Attach (@)" :disabled="context.length >= ASSISTANT_LIMITS.context" @mousedown.prevent @click="insertAt">
          <PhAt aria-hidden="true" />
        </UiButton>
        <UiButton v-if="answering" icon size="sm" aria-label="Stop" title="Stop (Esc)" @click="emit('stop')"><PhStop weight="fill" aria-hidden="true" /></UiButton>
        <UiButton v-else icon size="sm" variant="primary" aria-label="Send" :disabled="disabled || !text.trim()" @click="emit('send')"><PhArrowUp weight="bold" aria-hidden="true" /></UiButton>
      </div>
    </div>
  </div>
</template>
