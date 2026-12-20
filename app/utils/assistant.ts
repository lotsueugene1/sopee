import type { AssistantCitation, AssistantContextItem, AssistantEvent, AssistantProposal } from '#shared/assistant'
import { renderMarkdown } from './markdown'

/*
 * The assistant's answers on the page: how streamed events build an answer, and how its text is
 * shown with numbered citations. Pure functions, so they're tested on their own.
 */

export type ProposalState = 'open' | 'creating' | 'created' | 'discarded' | 'failed'
export type AnswerPart =
  | { kind: 'text'; text: string; cites: AssistantCitation[]; afterTool: boolean }
  | { kind: 'tool'; id: string; name?: string; label: string; state: 'running' | 'ok' | 'failed' }
  | { kind: 'proposal'; proposal: AssistantProposal; state: ProposalState; ref?: string; waitingOn?: string; error?: string }

export interface UserTurn {
  id: string
  role: 'user'
  text: string
  /** What the question was about (attached with @ or from a page) */
  context?: AssistantContextItem[]
  /** What happened in the app that was sent along with it */
  notes?: string[]
  /** Where the question starts in the model's history, so it can be edited or answered again */
  historyAt?: number
  at?: string
}
/** Questions to try, where nothing has been asked yet */
export const STARTERS = [
  'What did we decide recently, and what still needs a change?',
  'Which documents are due for review in the next month?',
  'Who has to approve a policy change?',
] as const

export type FeedbackReason = 'wrong' | 'missing_source' | 'incomplete' | 'not_helpful' | 'other'
export interface AssistantTurn {
  id: string
  role: 'assistant'
  parts: AnswerPart[]
  status: 'streaming' | 'done' | 'stopped' | 'error'
  error?: string
  /** How to try again after an error: carry on from where it stopped, or ask the question again */
  retry?: { kind: 'continue' } | { kind: 'resend' }
  /** The model stopped for a reason other than finishing (length, refusal) */
  notice?: string
  /** What the person might ask next */
  followUps?: string[]
  feedback?: { rating: 1 | -1; reason?: FeedbackReason; comment?: string }
  startedAt?: number
  /** How long the answer took */
  ms?: number
}
export type Turn = UserTurn | AssistantTurn

/** Applies one streamed event to the answer being written. */
export function applyEvent(turn: AssistantTurn, e: AssistantEvent) {
  const last = turn.parts.at(-1)
  switch (e.t) {
    case 'block':
      turn.parts.push({ kind: 'text', text: '', cites: [], afterTool: !!last && last.kind !== 'text' })
      break
    case 'text':
      if (last?.kind === 'text') last.text += e.d
      else turn.parts.push({ kind: 'text', text: e.d, cites: [], afterTool: !!last })
      break
    case 'cite': {
      const text = turn.parts.findLast((p) => p.kind === 'text')
      if (text?.kind === 'text') text.cites.push(e.c)
      break
    }
    case 'tool':
      turn.parts.push({ kind: 'tool', id: e.id, name: e.name, label: e.label, state: 'running' })
      break
    case 'tool_done': {
      const step = turn.parts.find((p) => p.kind === 'tool' && p.id === e.id)
      if (step?.kind === 'tool') step.state = e.ok ? 'ok' : 'failed'
      break
    }
    case 'proposal':
      turn.parts.push({ kind: 'proposal', proposal: e.proposal, state: 'open' })
      break
  }
}

/** Search result titles carry the section id for the assistant; people don't need it */
export const cleanTitle = (t: string) => t.replace(/\s*\[section_id [^\]]+\]\s*$/, '').replace(/\s+—\s+/g, ' · ')

export interface AnswerSource { n: number; source: string; title: string; quotes: string[] }

/** The answer's sources, numbered in the order it first cites them, with the passages quoted. */
export function answerSources(parts: AnswerPart[]): AnswerSource[] {
  const list: AnswerSource[] = []
  for (const p of parts) {
    if (p.kind !== 'text') continue
    for (const c of p.cites) {
      const title = cleanTitle(c.title)
      let s = list.find((x) => x.source === c.source && x.title === title)
      if (!s) list.push((s = { n: list.length + 1, source: c.source, title, quotes: [] }))
      const quote = c.text.trim()
      if (quote && !s.quotes.includes(quote)) s.quotes.push(quote)
    }
  }
  return list
}

/**
 * Lines like "Let me look that up." written just before a lookup: short, citing nothing, and
 * followed by a tool call. The list of lookups already says what's happening, so they're not shown.
 */
export function narration(parts: AnswerPart[]): Set<number> {
  const out = new Set<number>()
  parts.forEach((p, i) => {
    if (p.kind !== 'text' || p.cites.length || p.text.trim().length > 160) return
    const next = parts.slice(i + 1).find((x) => x.kind !== 'text' || x.text.trim())
    if (next?.kind === 'tool') out.add(i)
  })
  return out
}

/** Placeholder for a citation marker while the Markdown renders (private-use characters) */
const MARK = (n: number) => `\uE000${n}\uE001`

/** The answer's text as HTML, each cited passage followed by its source numbers. */
export function answerHtml(parts: AnswerPart[], turnId: string, sources = answerSources(parts)): string {
  let md = ''
  const skip = narration(parts)
  for (const [i, p] of parts.entries()) {
    if (p.kind !== 'text' || skip.has(i)) continue
    const numbers = [...new Set(p.cites.map((c) => sources.find((s) => s.source === c.source && s.title === cleanTitle(c.title))?.n))]
    const marks = numbers.filter((n): n is number => !!n).map(MARK).join('')
    // Text from after a lookup starts a new paragraph rather than running on
    if (p.afterTool && md.trim()) md = md.replace(/\s*$/, '\n\n')
    md += marks ? p.text.replace(/\s*$/, (ws) => marks + ws) : p.text
  }
  return renderMarkdown(md).replace(/\uE000(\d+)\uE001/g, (_, n) => `<sup class="sp-cite"><a href="#src-${turnId}-${n}" aria-label="Source ${n}">${n}</a></sup>`)
}

/** The answer as Markdown, for copying: citations as [n], with the sources listed under it. */
export function answerMarkdown(parts: AnswerPart[], origin = '', sources = answerSources(parts)): string {
  let md = ''
  const skip = narration(parts)
  for (const [i, p] of parts.entries()) {
    if (p.kind !== 'text' || skip.has(i)) continue
    const numbers = [...new Set(p.cites.map((c) => sources.find((s) => s.source === c.source && s.title === cleanTitle(c.title))?.n))].filter(Boolean)
    if (p.afterTool && md.trim()) md = md.replace(/\s*$/, '\n\n')
    const marks = numbers.map((n) => `[${n}]`).join('')
    md += marks ? p.text.replace(/\s*$/, (ws) => marks + ws) : p.text
  }
  md = md.trim()
  for (const p of parts) {
    if (p.kind !== 'proposal') continue
    const d = p.proposal
    md += `\n\n**Drafted change: ${d.title}** (${d.documentNumber} ${d.section})\n\n${d.after}`
  }
  if (sources.length) md += `\n\nSources:\n${sources.map((s) => `[${s.n}] ${s.title}: ${/^https?:/.test(s.source) ? '' : origin}${s.source}`).join('\n')}`
  return md
}

/** The answer's words alone (no citations, sources or drafts): what follow-up suggestions are based on */
export function answerPlain(parts: AnswerPart[]): string {
  const skip = narration(parts)
  return parts.filter((p, i) => p.kind === 'text' && !skip.has(i)).map((p) => (p as Extract<AnswerPart, { kind: 'text' }>).text).join('').trim()
    + parts.filter((p) => p.kind === 'proposal').map((p) => {
      const d = (p as Extract<AnswerPart, { kind: 'proposal' }>).proposal
      return `\n[Drafted a change to ${d.documentNumber} ${d.section}: ${d.title}]`
    }).join('')
}

export interface ConversationSummary { id: string; title: string; pinned: boolean; updatedAt: string }

/** Conversations for the list: pinned first, then by how recently they were used. */
export function groupConversations(list: ConversationSummary[], now = new Date()): { label: string; items: ConversationSummary[] }[] {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const today = day(now)
  const groups: { label: string; items: ConversationSummary[] }[] = []
  const add = (label: string, c: ConversationSummary) => {
    let g = groups.find((x) => x.label === label)
    if (!g) groups.push((g = { label, items: [] }))
    g.items.push(c)
  }
  const sorted = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  for (const c of sorted.filter((x) => x.pinned)) add('Pinned', c)
  for (const c of sorted.filter((x) => !x.pinned)) {
    const age = Math.round((today - day(new Date(c.updatedAt))) / 86_400_000)
    add(age <= 0 ? 'Today' : age === 1 ? 'Yesterday' : age < 7 ? 'Previous 7 days' : age < 30 ? 'Previous 30 days' : 'Older', c)
  }
  return groups
}

/** A title from the question, until the assistant names the conversation */
export function provisionalTitle(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= 60) return t
  const cut = t.slice(0, 60)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60)}…`
}
