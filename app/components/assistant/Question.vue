<script setup lang="ts">
import { PhBookOpenText, PhChatCircleDots, PhCheck, PhCopy, PhGitPullRequest, PhPencilSimple } from '@phosphor-icons/vue'
import type { AssistantContextItem } from '#shared/assistant'
import type { UserTurn } from '~/utils/assistant'

/** A question in the conversation: what was attached, the words, and copy / edit. */
const { turn } = defineProps<{ turn: UserTurn }>()
const { busy, resend } = useAssistant()

const editing = ref(false)
const draft = ref('')
const box = ref<HTMLTextAreaElement | null>(null)
const copied = ref(false)

const ICON = { document: PhBookOpenText, decision: PhChatCircleDots, change_request: PhGitPullRequest }
const href = (c: AssistantContextItem) =>
  c.kind === 'document' ? `/library/${c.id}` : c.kind === 'decision' ? `/decisions/${c.ref}` : `/review/${c.ref}`

function edit() {
  if (busy.value || turn.historyAt === undefined) return
  draft.value = turn.text
  editing.value = true
  nextTick(() => {
    box.value?.focus()
    box.value?.setSelectionRange(draft.value.length, draft.value.length)
  })
}

function save() {
  const t = draft.value.trim()
  if (!t || busy.value) return
  editing.value = false
  resend(turn, t)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save() }
  if (e.key === 'Escape') { e.preventDefault(); editing.value = false }
}

async function copy() {
  await navigator.clipboard.writeText(turn.text)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

defineExpose({ edit })
</script>

<template>
  <div class="group flex flex-col items-end gap-1">
    <ul v-if="turn.context?.length" class="flex max-w-[85%] flex-wrap justify-end gap-1.5" aria-label="Attached">
      <li v-for="c in turn.context" :key="`${c.kind}:${c.ref}`">
        <NuxtLink :to="href(c)" class="flex max-w-[280px] items-center gap-1 rounded-[6px] border-[0.5px] border-line-card bg-surface-card px-1.5 py-0.5 text-[12px] text-ink-2 hover:text-ink-1">
          <component :is="ICON[c.kind]" :size="12" class="shrink-0 text-ink-4" aria-hidden="true" />
          <span class="font-mono text-[11px] text-ink-3">{{ c.ref }}</span>
          <span class="truncate">{{ c.label }}</span>
        </NuxtLink>
      </li>
    </ul>

    <form v-if="editing" class="w-full max-w-[85%] rounded-[12px] border-[0.5px] border-line-strong bg-surface-field p-2 shadow-well" @submit.prevent="save">
      <label :for="`edit-${turn.id}`" class="sr-only">Edit your question</label>
      <textarea :id="`edit-${turn.id}`" ref="box" v-model="draft" rows="3" class="w-full resize-y bg-transparent px-1 text-[13.5px]/5 text-ink-1 outline-none" @keydown="onKeydown" />
      <div class="flex items-center justify-end gap-2">
        <span class="mr-auto pl-1 text-[11.5px] text-ink-4">Asking again replaces the answers after this.</span>
        <UiButton size="sm" @click="editing = false">Cancel</UiButton>
        <UiButton size="sm" variant="primary" type="submit" :disabled="!draft.trim() || busy">Send</UiButton>
      </div>
    </form>
    <p v-else class="max-w-[85%] rounded-[12px] bg-surface-well px-3.5 py-2 text-[13.5px]/5 whitespace-pre-wrap text-ink-1">{{ turn.text }}</p>

    <div v-if="!editing" class="flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
      <button type="button" class="sp-assist-act" :aria-label="copied ? 'Copied' : 'Copy question'" :title="copied ? 'Copied' : 'Copy'" @click="copy">
        <PhCheck v-if="copied" :size="14" aria-hidden="true" /><PhCopy v-else :size="14" aria-hidden="true" />
      </button>
      <button v-if="turn.historyAt !== undefined" type="button" class="sp-assist-act" aria-label="Edit question" title="Edit and ask again" :disabled="busy" @click="edit">
        <PhPencilSimple :size="14" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
