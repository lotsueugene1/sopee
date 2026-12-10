<script setup lang="ts">
import { PhArrowDown, PhChatsCircle, PhClockCounterClockwise, PhNotePencil, PhSidebarSimple, PhWarningCircle } from '@phosphor-icons/vue'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, VisuallyHidden } from 'reka-ui'
import type { AssistantContextItem } from '#shared/assistant'
import type { AssistantTurn } from '~/utils/assistant'

// One page instance for /assistant and /assistant/<id>, so switching conversations doesn't remount it
definePageMeta({ key: 'assistant', crumbs: [{ label: 'Assistant', to: '/assistant' }] })

const route = useRoute()
const router = useRouter()
const { current, turns, busy, answering, saveFailed, ask, stop, startNew, openConversation, loadList } = useAssistant()
const { myQueue, openDecisions, canEdit, orgId, documents, decisions, revisions } = useSopee()

useHead({ title: computed(() => `${current.value?.title || 'Assistant'} · Sopee`) })

const draft = ref('')
const context = ref<AssistantContextItem[]>([])
const composer = ref<{ focus: (at?: number) => void } | null>(null)
const list = ref<HTMLElement | null>(null)
const missing = ref(false)
const loading = ref(false)

// ── scrolling ────────────────────────────────────────────────────────────────────────────────
// Follow the answer as it's written, unless the person has scrolled up to read
const pinned = ref(true)
function onScroll() {
  const el = list.value
  if (el) pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 80
}
function scrollToEnd(smooth = false) {
  nextTick(() => list.value?.scrollTo({ top: list.value.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }))
}
watch(turns, () => { if (pinned.value) scrollToEnd() }, { deep: true, flush: 'post' })

// ── which conversation is open ───────────────────────────────────────────────────────────────
const routeId = computed(() => (typeof route.params.id === 'string' && route.params.id) || null)

watch([routeId, orgId], async ([id]) => {
  missing.value = false
  if (!orgId.value) return
  if (!id) {
    const c = current.value
    const fresh = route.query.q || route.query.about
    // Back to the assistant from elsewhere: carry on where they were
    if (!fresh && c && c.turns.length && c.orgId === orgId.value) return router.replace(`/assistant/${c.id}`)
    startNew()
    return
  }
  if (current.value?.id === id) return
  loading.value = true
  missing.value = !(await openConversation(id))
  loading.value = false
  pinned.value = true
  scrollToEnd()
}, { immediate: true })

// Switching workspace: this conversation belongs to the other one
watch(orgId, (now, before) => {
  if (before && now !== before && current.value && current.value.orgId !== now) {
    startNew()
    router.replace('/assistant')
  }
  loadList()
})

// ── asking ───────────────────────────────────────────────────────────────────────────────────
function send(text = draft.value) {
  const t = text.trim()
  if (!t || busy.value) return
  const ctx = context.value
  draft.value = ''
  context.value = []
  pinned.value = true
  ask(t, ctx)
  // A new conversation gets its own address once something is asked in it
  if (!routeId.value && current.value?.turns.length) router.replace(`/assistant/${current.value.id}`)
  composer.value?.focus()
}

function newConversation() {
  startNew()
  draft.value = ''
  context.value = []
  sheetOpen.value = false
  if (routeId.value) router.push('/assistant')
  nextTick(() => composer.value?.focus())
}

// Arrow up in an empty composer edits the last question
const questions = new Map<string, { edit: () => void }>()
function editLast() {
  const q = [...turns.value].reverse().find((t) => t.role === 'user')
  if (q && !busy.value) questions.get(q.id)?.edit()
}

const lastAnswer = computed(() => [...turns.value].reverse().find((t) => t.role === 'assistant') as AssistantTurn | undefined)

// ── starting points ──────────────────────────────────────────────────────────────────────────
/** "Ask about this" on a document, decision or change request: /assistant?about=document:<id> */
function resolveAbout(v: string): AssistantContextItem | null {
  const [kind, key] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)]
  if (kind === 'document') {
    const d = documents.value.find((x) => x.id === key || x.number === key)
    return d ? { kind, id: d.id, ref: d.number, label: d.title } : null
  }
  if (kind === 'decision') {
    const d = decisions.value.find((x) => x.ref === key || x.id === key)
    return d ? { kind, id: d.id, ref: d.ref, label: d.summary } : null
  }
  if (kind === 'change_request') {
    const r = revisions.value.find((x) => x.ref === key || x.id === key)
    return r ? { kind, id: r.id, ref: r.ref, label: r.title } : null
  }
  return null
}

const about = computed(() => context.value.length === 1 && !turns.value.length ? context.value[0]! : null)

const suggestions = computed(() => {
  const a = about.value
  if (a?.kind === 'document') {
    return [
      'Summarize this document: who it’s for and what it requires.',
      'What changed in its latest version, and why?',
      'Who hasn’t acknowledged the current version?',
      'Is anything in it out of date or inconsistent with our decisions?',
    ]
  }
  if (a?.kind === 'decision') {
    return [
      'Was this actually decided, and by whom?',
      'Which SOPs would this decision change?',
      canEdit.value ? 'Draft the changes this decision calls for.' : 'Has anything been changed because of this yet?',
      'Who does this affect?',
    ]
  }
  if (a?.kind === 'change_request') {
    return [
      'Explain what this changes and why.',
      'Who still has to approve this, and who’s holding it up?',
      'Does this conflict with anything else in our SOPs?',
      'What happens when it’s published: who has to read it?',
    ]
  }
  const d = openDecisions.value[0]
  return [
    myQueue.value.length ? 'What’s waiting on me?' : 'Which change requests are in review, and who are they waiting on?',
    'What did we decide recently, and what still needs a change?',
    'Which documents are due for review in the next month?',
    canEdit.value && d ? `Draft the changes for ${d.ref}: ${d.summary}` : 'Who has to approve a policy change?',
  ]
})

function takeQuery() {
  const q = typeof route.query.q === 'string' ? route.query.q : ''
  const a = typeof route.query.about === 'string' ? route.query.about : ''
  if (!q && !a) return true
  if (!orgId.value) return false
  const item = a ? resolveAbout(a) : null
  // The workspace may still be loading: wait for the item to be known
  if (a && !item && !documents.value.length) return false
  router.replace({ query: {} })
  if (item) context.value = [item]
  if (q) send(q)
  else nextTick(() => composer.value?.focus())
  return true
}
// Also when search sends a question here while the page is already open
watch([() => route.query, documents, orgId], takeQuery, { immediate: true })

// ── conversation list ────────────────────────────────────────────────────────────────────────
const RAIL_KEY = 'sopee:assistant-history'
const railOpen = ref(true)
const sheetOpen = ref(false)
watch(railOpen, (v) => localStorage.setItem(RAIL_KEY, v ? '1' : '0'))
watch(() => route.fullPath, () => (sheetOpen.value = false))

onMounted(() => {
  railOpen.value = localStorage.getItem(RAIL_KEY) !== '0'
  loadList()
  if (!route.query.q && !route.query.about) composer.value?.focus()
  scrollToEnd()
})
</script>

<template>
  <div class="flex h-full min-h-0">
    <UiPageHeader title="Assistant" hidden>
      <!-- Narrow screens have no list beside the conversation, so its controls sit in the top bar -->
      <template #actions>
        <UiButton size="sm" class="xl:hidden" aria-label="Conversations" @click="sheetOpen = true"><PhClockCounterClockwise aria-hidden="true" /> <span class="max-sm:hidden">History</span></UiButton>
        <UiButton v-if="turns.length" size="sm" class="xl:hidden" @click="newConversation"><PhNotePencil aria-hidden="true" /> <span class="max-sm:hidden">New conversation</span></UiButton>
      </template>
    </UiPageHeader>

    <aside v-if="railOpen" class="hidden w-[248px] shrink-0 border-r-[0.5px] border-line bg-surface-canvas xl:block" aria-label="Your conversations">
      <AssistantHistory @new="newConversation" @hide="railOpen = false" />
    </aside>
    <DialogRoot v-model:open="sheetOpen">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-40 bg-surface-overlay xl:hidden" />
        <DialogContent class="fixed inset-y-0 right-0 z-50 w-[288px] max-w-[85vw] border-l-[0.5px] border-line bg-surface-canvas shadow-pop xl:hidden">
          <VisuallyHidden>
            <DialogTitle>Your conversations</DialogTitle>
            <DialogDescription>Open, rename or delete a saved conversation</DialogDescription>
          </VisuallyHidden>
          <AssistantHistory in-sheet @new="newConversation" @hide="sheetOpen = false" />
        </DialogContent>
      </DialogPortal>
    </DialogRoot>

    <div class="relative flex min-w-0 flex-1 flex-col">
      <!-- The list's controls stay where the list was while it's hidden -->
      <div v-if="!railOpen" class="absolute top-2 left-2 z-10 hidden items-center gap-0.5 xl:flex">
        <UiButton icon size="sm" variant="ghost" aria-label="Show conversations" title="Show conversations" @click="railOpen = true"><PhSidebarSimple aria-hidden="true" /></UiButton>
        <UiButton icon size="sm" variant="ghost" aria-label="New conversation" title="New conversation" @click="newConversation"><PhNotePencil aria-hidden="true" /></UiButton>
      </div>
      <div ref="list" class="sp-scroll min-h-0 flex-1" @scroll.passive="onScroll">
        <div class="mx-auto flex w-full max-w-[760px] flex-col px-4 sm:px-6">
          <div v-if="loading" class="flex min-h-[50vh] items-center justify-center text-[13px] text-ink-4">Opening the conversation…</div>

          <div v-else-if="missing" class="flex min-h-[60vh] flex-col items-center justify-center py-12 text-center">
            <PhWarningCircle :size="22" class="text-ink-4" aria-hidden="true" />
            <h2 class="mt-3 text-[15px] font-medium text-ink-1">This conversation isn’t available</h2>
            <p class="mt-1 max-w-sm text-[13px]/5 text-ink-3">It may have been deleted, or it belongs to someone else. Conversations are only visible to the person who had them.</p>
            <UiButton class="mt-4" @click="newConversation"><PhNotePencil aria-hidden="true" /> New conversation</UiButton>
          </div>

          <div v-else-if="!turns.length" class="flex min-h-[60vh] flex-col items-center justify-center py-12 text-center">
            <span class="flex size-10 items-center justify-center rounded-[10px] border-[0.5px] border-line-control bg-surface-raised text-ink-3 shadow-tile" aria-hidden="true">
              <PhChatsCircle :size="20" weight="fill" />
            </span>
            <h2 class="mt-4 text-[17px]/6 font-medium tracking-[-0.01em] text-ink-1">{{ about ? `Ask about ${about.ref}` : 'Ask about your documents and changes' }}</h2>
            <p class="mt-1.5 max-w-md text-[13px]/5 text-pretty text-ink-3">
              <template v-if="about">{{ about.label }}</template>
              <template v-else>Answers come from your SOPs, decisions and change requests, with the passages they rely on. {{ canEdit ? 'It can also draft changes for you to confirm.' : '' }}</template>
            </p>
            <div class="mt-6 grid w-full max-w-xl gap-2 sm:grid-cols-2">
              <button
                v-for="s in suggestions" :key="s" type="button"
                class="cursor-pointer rounded-[9px] border-[0.5px] border-line-card bg-surface-card px-3 py-2.5 text-left text-[12.5px]/5 text-ink-2 shadow-tile transition-colors hover:border-line-strong hover:text-ink-1"
                @click="send(s)"
              >
                <span class="line-clamp-2">{{ s }}</span>
              </button>
            </div>
            <p v-if="!about" class="mt-5 text-[12px] text-ink-4">
              Type <kbd class="rounded border-[0.5px] border-line-control px-1 font-mono text-[11px]">@</kbd> to attach a document, decision or change request, or
              <kbd class="rounded border-[0.5px] border-line-control px-1 font-mono text-[11px]">/</kbd> for quick actions.
            </p>
          </div>

          <div v-else class="flex flex-col gap-6 py-6" aria-live="polite" :aria-busy="answering">
            <template v-for="t in turns" :key="t.id">
              <AssistantQuestion v-if="t.role === 'user'" :ref="(el: any) => (el ? questions.set(t.id, el) : questions.delete(t.id))" :turn="t" />
              <AssistantAnswer v-else :turn="t" :last="t === lastAnswer" @ask="send" />
            </template>
          </div>
        </div>
      </div>

      <button
        v-if="!pinned && turns.length" type="button"
        class="absolute bottom-[104px] left-1/2 z-10 flex size-8 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full bg-surface-card text-ink-2 shadow-pop ring-[0.5px] ring-line-card hover:text-ink-1"
        aria-label="Scroll to the latest" @click="pinned = true; scrollToEnd(true)"
      >
        <PhArrowDown :size="15" weight="bold" aria-hidden="true" />
      </button>

      <div class="shrink-0 border-t-[0.5px] border-line bg-surface-app">
        <form class="mx-auto w-full max-w-[760px] px-4 pt-3 pb-2 sm:px-6" @submit.prevent="send()">
          <AssistantComposer
            ref="composer" v-model="draft" v-model:context="context"
            :answering="answering" :disabled="busy || missing"
            @send="send()" @stop="stop" @edit-last="editLast"
          />
          <p class="mt-1.5 text-center text-[11.5px]/4 text-ink-4">
            <template v-if="saveFailed">This conversation couldn’t be saved; it’s kept on this page until you leave.</template>
            <template v-else-if="busy && !answering">Answering in another conversation…</template>
            <template v-else>Answers cite the passages they rely on; check them before acting. Drafted changes go through approval like any other.</template>
          </p>
        </form>
      </div>
    </div>
  </div>
</template>
