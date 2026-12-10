import type { AssistantContextItem, AssistantEvent, AssistantSuggestions } from '#shared/assistant'
import {
  answerPlain, answerSources, applyEvent, provisionalTitle,
  type AnswerPart, type AssistantTurn, type ConversationSummary, type FeedbackReason, type Turn, type UserTurn,
} from '~/utils/assistant'

/*
 * The person's conversations with the assistant in this workspace. Each one keeps what the page
 * shows (turns), the model's own message list (history, sent back with each question) and what
 * happened in the app since the last answer (notes). They're saved to the database as they change,
 * readable only by the person who had them (row level security), so they can be reopened from any
 * device.
 *
 * Drafted changes are confirmed here, through the same route as any proposal (POST
 * /api/revisions), so they get the same checks, approval routing and audit entry. The assistant
 * hears what happened at the start of the next question.
 */

export interface Conversation {
  id: string
  orgId: string
  title: string
  pinned: boolean
  turns: Turn[]
  history: unknown[]
  notes: string[]
  /** In the database */
  saved: boolean
  /** Named by the person, so the assistant doesn't rename it */
  renamed?: boolean
}

interface ListState { scope: string; items: ConversationSummary[]; loaded: boolean; error?: string }

const MAX_CONTINUES = 8
const uid = () => crypto.randomUUID()
/** Saves in order, one at a time per conversation, so an older copy never lands after a newer one */
const saving = new Map<string, Promise<unknown>>()

export function useAssistant() {
  const { orgId, refresh, canEdit } = useSopee()
  const { user } = useAuth()
  const { notify } = useToast()
  const scope = computed(() => `${user.value?.id ?? ''}:${orgId.value ?? ''}`)

  const list = useState<ListState>('assistant:list', () => ({ scope: '', items: [], loaded: false }))
  const open = useState<Record<string, Conversation>>('assistant:open', () => ({}))
  const currentId = useState<string | null>('assistant:current', () => null)
  const busyId = useState<string | null>('assistant:busy', () => null)
  const controller = useState<AbortController | null>('assistant:abort', () => null)
  const saveFailed = useState<boolean>('assistant:save-failed', () => false)

  const current = computed<Conversation | null>(() => (currentId.value ? open.value[currentId.value] ?? null : null))
  const turns = computed<Turn[]>(() => current.value?.turns ?? [])
  const busy = computed(() => !!busyId.value)
  /** This conversation is the one being answered */
  const answering = computed(() => !!busyId.value && busyId.value === currentId.value)
  const conversations = computed(() => (list.value.scope === scope.value ? list.value.items : []))

  // ── the list ───────────────────────────────────────────────────────────────────────────────
  async function loadList(force = false) {
    if (!import.meta.client || !orgId.value || !user.value) return
    if (!force && list.value.scope === scope.value && list.value.loaded) return
    const s = scope.value
    const { data, error } = await (await backend()).from('assistant_conversation')
      .select('id, title, pinned, updated_at').eq('org_id', orgId.value).order('updated_at', { ascending: false }).limit(300)
    if (s !== scope.value) return
    list.value = {
      scope: s, loaded: true,
      items: (data ?? []).map((r) => ({ id: r.id, title: r.title, pinned: r.pinned, updatedAt: r.updated_at })),
      error: error ? 'Couldn’t load your conversations.' : undefined,
    }
  }

  function upsertSummary(c: ConversationSummary) {
    if (list.value.scope !== scope.value) return
    const items = list.value.items.filter((x) => x.id !== c.id)
    list.value.items = [c, ...items]
  }

  // ── opening ────────────────────────────────────────────────────────────────────────────────
  /** A new, empty conversation (reuses the open one if nothing has been asked in it yet). */
  function startNew(): Conversation {
    const c = current.value
    if (c && !c.turns.length && !c.saved && c.orgId === orgId.value) return c
    const fresh: Conversation = { id: uid(), orgId: orgId.value!, title: '', pinned: false, turns: [], history: [], notes: [], saved: false }
    open.value[fresh.id] = fresh
    currentId.value = fresh.id
    return open.value[fresh.id]!
  }

  /** Opens a saved conversation; false if it can't be found (deleted, or not this person's). */
  async function openConversation(id: string): Promise<boolean> {
    if (open.value[id]) {
      currentId.value = id
      return true
    }
    const { data, error } = await (await backend()).from('assistant_conversation')
      .select('id, org_id, title, pinned, turns, history, notes').eq('id', id).maybeSingle()
    if (error || !data) return false
    const turns = (data.turns ?? []) as unknown as Turn[]
    // An answer cut off by a reload can't be resumed
    for (const t of turns) if (t.role === 'assistant' && t.status === 'streaming' && busyId.value !== id) t.status = 'stopped'
    open.value[id] = {
      id, orgId: data.org_id, title: data.title, pinned: data.pinned, saved: true, turns,
      history: (data.history ?? []) as unknown[], notes: (data.notes ?? []) as string[],
    }
    currentId.value = id
    return true
  }

  // ── saving ─────────────────────────────────────────────────────────────────────────────────
  function save(c: Conversation): Promise<unknown> {
    if (!import.meta.client) return Promise.resolve()
    const run = async () => {
      const { data, error } = await (await backend()).from('assistant_conversation').upsert({
        id: c.id, org_id: c.orgId, title: c.title, pinned: c.pinned,
        turns: c.turns as never, history: c.history as never, notes: c.notes as never,
      }).select('updated_at').single()
      if (error) {
        console.warn('[assistant] save failed', error.code, error.message)
        saveFailed.value = true
        return
      }
      saveFailed.value = false
      c.saved = true
      if (c.orgId === orgId.value) upsertSummary({ id: c.id, title: c.title, pinned: c.pinned, updatedAt: data.updated_at })
    }
    const p = (saving.get(c.id) ?? Promise.resolve()).then(run, run)
    saving.set(c.id, p)
    return p
  }

  // ── asking ─────────────────────────────────────────────────────────────────────────────────
  async function token() {
    const { data } = await (await backend()).auth.getSession()
    return (data?.session as { access_token?: string } | null)?.access_token
  }

  /** Runs one request; resolves with the step's last event. */
  async function step(c: Conversation, turn: AssistantTurn, body: Record<string, unknown>, signal: AbortSignal): Promise<Extract<AssistantEvent, { t: 'done' | 'error' }>> {
    const res = await fetch('/api/assistant/chat', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` },
      body: JSON.stringify({ orgId: c.orgId, ...body }),
    })
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => null) as { statusMessage?: string } | null
      return { t: 'error', message: err?.statusMessage ?? 'The assistant couldn’t answer. Try again.', messages: [] }
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line) continue
        const e = JSON.parse(line) as AssistantEvent
        if (e.t === 'done' || e.t === 'error') return e
        applyEvent(turn, e)
      }
    }
    return { t: 'error', message: 'The answer was cut off. Try again.', messages: [] }
  }

  /** The question an answer replies to */
  const questionOf = (c: Conversation, turn: AssistantTurn) => {
    const i = c.turns.indexOf(turn)
    const q = c.turns[i - 1]
    return q?.role === 'user' ? q : null
  }

  /** Runs a turn to the end, following "continue" steps. `first` is the opening request. */
  async function runTurn(c: Conversation, turn: AssistantTurn, first: { message?: string; notes?: string[]; context?: AssistantContextItem[]; continue?: boolean }) {
    const ac = new AbortController()
    controller.value = ac
    busyId.value = c.id
    Object.assign(turn, { status: 'streaming', error: undefined, retry: undefined, notice: undefined, followUps: undefined })
    const started = (turn.startedAt = Date.now())
    // The question is in the history once a step has completed anything (the server sends it back first)
    let asked = !!first.continue
    let body: Record<string, unknown> = { history: c.history, ...first }
    try {
      for (let n = 0; n <= MAX_CONTINUES; n++) {
        const end = await step(c, turn, body, ac.signal)
        c.history = [...c.history, ...end.messages]
        if (end.messages.length) asked = true
        if (end.t === 'error') {
          turn.status = 'error'
          turn.error = end.message
          turn.retry = asked ? { kind: 'continue' } : { kind: 'resend' }
          return
        }
        if (end.stop !== 'continue') {
          turn.status = 'done'
          if (end.stop === 'max_tokens') turn.notice = 'The answer hit its length limit. Ask for the rest, or a shorter answer.'
          if (end.stop === 'refusal') turn.notice = 'The assistant declined to answer this. Try rephrasing the question.'
          return
        }
        body = { history: c.history, continue: true }
      }
      turn.status = 'error'
      turn.error = 'This is taking too many steps. Try a narrower question.'
      turn.retry = { kind: 'continue' }
    } catch {
      if (ac.signal.aborted) {
        turn.status = 'stopped'
        // Stopped before the question reached the conversation: what happened in the app is still news
        if (!asked) c.notes.unshift(...(first.notes ?? []))
      } else {
        turn.status = 'error'
        turn.error = 'Couldn’t reach the server. Check your connection and try again.'
        turn.retry = asked ? { kind: 'continue' } : { kind: 'resend' }
      }
    } finally {
      turn.ms = Date.now() - started
      for (const p of turn.parts) if (p.kind === 'tool' && p.state === 'running') p.state = turn.status === 'done' ? 'ok' : 'failed'
      busyId.value = null
      controller.value = null
      save(c)
      if (turn.status === 'done') suggest(c, turn)
    }
  }

  /** Title for a new conversation and what to ask next, once an answer is complete */
  async function suggest(c: Conversation, turn: AssistantTurn) {
    const q = questionOf(c, turn)
    const answer = answerPlain(turn.parts)
    if (!q || !answer) return
    const wantTitle = !c.renamed && c.turns.filter((t) => t.role === 'assistant').length === 1
    try {
      const r = await api<AssistantSuggestions>('/api/assistant/suggest', { orgId: c.orgId, question: q.text, answer, title: wantTitle })
      turn.followUps = r.followUps
      if (r.title && wantTitle && !c.renamed) c.title = r.title
      if (r.followUps.length || r.title) save(c)
    } catch {
      // Optional: the answer is already there
    }
  }

  /** Asks a question in the open conversation (starting one if needed). */
  async function ask(text: string, context: AssistantContextItem[] = []) {
    const message = text.trim()
    if (!message || busy.value || !orgId.value) return
    const c = current.value ?? startNew()
    const notes = c.notes.splice(0)
    c.turns.push({ id: uid(), role: 'user', text: message, context: context.length ? context : undefined, notes: notes.length ? notes : undefined, historyAt: c.history.length, at: new Date().toISOString() })
    c.turns.push({ id: uid(), role: 'assistant', parts: [], status: 'streaming' })
    if (!c.title) c.title = provisionalTitle(message)
    // Work on the reactive copy, so the page updates as events arrive
    const turn = c.turns.at(-1) as AssistantTurn
    save(c)
    await runTurn(c, turn, { message, notes, context })
  }

  /**
   * Asks a question again (edited, or as it was): the conversation goes back to just before it,
   * and anything that happened in the app since is told again, as the model won't have seen it.
   */
  async function resend(question: UserTurn, text = question.text) {
    const c = current.value
    const message = text.trim()
    if (!c || busy.value || !message || question.historyAt === undefined) return
    const i = c.turns.indexOf(question)
    if (i < 0) return
    const dropped = c.turns.slice(i)
    const notes = [...dropped.flatMap((t) => (t.role === 'user' ? t.notes ?? [] : [])), ...c.notes.splice(0)]
    c.history = c.history.slice(0, question.historyAt)
    c.turns.splice(i)
    c.turns.push({ id: uid(), role: 'user', text: message, context: question.context, notes: notes.length ? notes : undefined, historyAt: c.history.length, at: new Date().toISOString() })
    c.turns.push({ id: uid(), role: 'assistant', parts: [], status: 'streaming' })
    const turn = c.turns.at(-1) as AssistantTurn
    save(c)
    await runTurn(c, turn, { message, notes, context: question.context })
  }

  /** Answers the question again, from scratch */
  function regenerate(turn: AssistantTurn) {
    const c = current.value
    const q = c && questionOf(c, turn)
    if (q) return resend(q)
  }

  async function retry(turn: AssistantTurn) {
    const c = current.value
    if (!c || busy.value || !turn.retry) return
    if (turn.retry.kind === 'continue') return runTurn(c, turn, { continue: true })
    const q = questionOf(c, turn)
    if (!q) return
    turn.parts = []
    return runTurn(c, turn, { message: q.text, notes: q.notes, context: q.context })
  }

  function stop() {
    controller.value?.abort()
  }

  // ── managing conversations ─────────────────────────────────────────────────────────────────
  async function rename(id: string, title: string) {
    const t = title.replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!t) return
    const c = open.value[id]
    if (c) {
      c.title = t
      c.renamed = true
      if (c.saved) save(c)
      return
    }
    const { data, error } = await (await backend()).from('assistant_conversation').update({ title: t }).eq('id', id).select('id, title, pinned, updated_at').single()
    if (error) return notify('Couldn’t rename the conversation.')
    upsertSummary({ id: data.id, title: data.title, pinned: data.pinned, updatedAt: data.updated_at })
  }

  async function setPinned(id: string, pinned: boolean) {
    const c = open.value[id]
    if (c) {
      c.pinned = pinned
      if (c.saved) save(c)
      return
    }
    const { data, error } = await (await backend()).from('assistant_conversation').update({ pinned }).eq('id', id).select('id, title, pinned, updated_at').single()
    if (error) return notify('Couldn’t change the conversation.')
    upsertSummary({ id: data.id, title: data.title, pinned: data.pinned, updatedAt: data.updated_at })
  }

  async function remove(id: string): Promise<boolean> {
    if (busyId.value === id) stop()
    await saving.get(id)
    const { error } = await (await backend()).from('assistant_conversation').delete().eq('id', id)
    if (error) {
      notify('Couldn’t delete the conversation.')
      return false
    }
    list.value.items = list.value.items.filter((x) => x.id !== id)
    delete open.value[id]
    if (currentId.value === id) currentId.value = null
    return true
  }

  // ── feedback ───────────────────────────────────────────────────────────────────────────────
  async function rate(turn: AssistantTurn, rating: 1 | -1, more: { reason?: FeedbackReason; comment?: string } = {}) {
    const c = current.value
    if (!c) return
    const db = await backend()
    // Clicking the same rating again takes it back
    if (turn.feedback?.rating === rating && !more.reason && !more.comment) {
      turn.feedback = undefined
      save(c)
      await db.from('assistant_feedback').delete().eq('turn_id', turn.id)
      return
    }
    turn.feedback = { rating, ...more }
    save(c)
    const { error } = await db.from('assistant_feedback').upsert({
      org_id: c.orgId, conversation_id: c.saved ? c.id : null, turn_id: turn.id, rating,
      reason: more.reason ?? null, comment: more.comment?.trim() || null,
      // Which sections it cited and which lookups it ran: no question or answer text
      sources: [...new Set(answerSources(turn.parts).map((s) => s.source))].slice(0, 40),
      tools: turn.parts.flatMap((p) => (p.kind === 'tool' && p.name ? [p.name] : [])).slice(0, 60),
    }, { onConflict: 'user_id,turn_id' })
    if (error) notify('Couldn’t send your feedback.')
  }

  // ── drafted changes ────────────────────────────────────────────────────────────────────────
  async function confirm(part: Extract<AnswerPart, { kind: 'proposal' }>) {
    const c = current.value
    if (!c || !canEdit.value || (part.state !== 'open' && part.state !== 'failed')) return
    const p = part.proposal
    part.state = 'creating'
    part.error = undefined
    try {
      const r = await api<{ ref: string; stages: { label: string; approvers: string[] }[] }>('/api/revisions', {
        orgId: c.orgId, sectionId: p.sectionId, title: p.title, rationale: p.rationale, after: p.after,
        changeType: p.changeType, effectiveOn: p.effectiveOn ?? undefined, decisionId: p.decisionId ?? undefined,
        via: 'assistant', expectBefore: p.before,
      })
      part.state = 'created'
      part.ref = r.ref
      part.waitingOn = p.route.stages[0] ? p.route.stages[0].names.join(p.route.stages[0].mode === 'all' ? ' and ' : ' or ') : undefined
      c.notes.push(`They created change request ${r.ref} from your draft “${p.title}” (${p.documentNumber} ${p.section}); it is now in review.`)
      refresh()
    } catch (e) {
      part.state = 'failed'
      part.error = apiError(e, 'Couldn’t create the change request.')
    } finally {
      save(c)
    }
  }

  function discard(part: Extract<AnswerPart, { kind: 'proposal' }>) {
    const c = current.value
    if (!c || (part.state !== 'open' && part.state !== 'failed')) return
    part.state = 'discarded'
    c.notes.push(`They discarded your draft “${part.proposal.title}” (${part.proposal.documentNumber} ${part.proposal.section}).`)
    save(c)
  }

  return {
    current, turns, busy, answering, conversations, list, saveFailed,
    loadList, startNew, openConversation, ask, resend, regenerate, retry, stop,
    rename, setPinned, remove, rate, confirm, discard,
  }
}
