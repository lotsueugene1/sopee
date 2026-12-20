import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { AssistantEvent, AssistantProposal } from '#shared/assistant'
import { isCalendarDay } from '#shared/utils/calendar-day'
import { CHANGE_TYPES, effectivePolicy, explain, type ChangeType } from '#shared/workflow'
import { isUuid, UUID_PATTERN } from '#shared/utils/ids'
import { searchSections, syncIndex } from '../retrieval'
import { searchMessages, syncMessageIndex } from '../retrieval/messages'
import { passageBody } from '../retrieval/chunk'

/*
 * What the assistant can look up and do. Every read goes through the caller's own session, so row
 * level security decides what exists for them, exactly as in the app: a viewer's assistant can't
 * see drafts any more than the viewer can. The one action, propose_change, only drafts: the page
 * shows it as a card and nothing is created until the person confirms it there.
 */

type Who = Awaited<ReturnType<typeof member>>
export type ToolOutput = string | Exclude<Anthropic.ToolResultBlockParam['content'], string | undefined>

export interface ToolContext {
  orgId: string
  who: Who
  today: string
  emit: (e: AssistantEvent) => void
  /** Aborted when the person stops the answer or leaves */
  signal?: AbortSignal
  /** Members of the workspace, and people who have left it, loaded once per turn */
  people: () => Promise<Roster>
}

type Roster = Map<string, { name: string; role: string; team: string; title: string }>

/**
 * Everyone the tools may name: the members, and people who have left (the history still names
 * them), marked so the assistant doesn't suggest asking them. Someone who came back is a member.
 */
export function rosterOf(members: Map<string, { name: string; role: string; team: string | null; title: string | null }>, former: { user_id: string; name: string }[]): Roster {
  return new Map([
    ...former.filter((f) => !members.has(f.user_id)).map((f) => [f.user_id, { name: `${f.name} (former member)`, role: 'former member', team: '', title: '' }] as const),
    ...[...members].map(([id, p]) => [id, { name: p.name, role: p.role, team: p.team ?? '', title: p.title ?? '' }] as const),
  ])
}

interface ToolSpec<S extends z.ZodTypeAny> {
  def: Anthropic.Tool
  schema: S
  /** What the page shows while it runs */
  label: (input: z.infer<S>) => string
  run: (input: z.infer<S>, ctx: ToolContext, toolUseId: string) => Promise<ToolOutput>
  /** Only for people who can propose changes (not viewers) */
  editorsOnly?: boolean
}

const tool = <S extends z.ZodTypeAny>(spec: ToolSpec<S>) => spec

const CHARS = { section: 6_000, document: 60_000, text: 8_000 }
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}… [${s.length - n} more characters]` : s)
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
const DOC_NUMBER = /^[A-Z]{2,8}-\d{1,5}$/i
const sectionLabel = (s: { number?: string | null; heading?: string | null }) => [s.number ? `§${s.number}` : '', s.heading ?? ''].filter(Boolean).join(' ') || 'Untitled section'
const docStatus = (s: string) => (s === 'draft' ? 'draft (never published)' : s)

/** A document the caller can see, by number (OPS-014), id, or part of its title. */
async function findDocument(ctx: ToolContext, ref: string, columns: string): Promise<{ doc: any | null; note?: string }> {
  const db = ctx.who.db
  const r = ref.trim()
  const base = () => db.from('document').select(columns).eq('org_id', ctx.orgId)
  if (isUuid(r)) return { doc: (await base().eq('id', r).maybeSingle()).data }
  if (DOC_NUMBER.test(r)) {
    const { data } = await base().ilike('number', r).maybeSingle()
    if (data) return { doc: data }
  }
  const { data } = await base().ilike('title', like(r)).limit(6)
  const rows = (data ?? []) as any[]
  if (rows.length === 1) return { doc: rows[0] }
  if (!rows.length) return { doc: null, note: `No document matches “${r}”. Try search_sops, or a document number such as OPS-014.` }
  return { doc: null, note: `Several documents match “${r}”: ${rows.map((d) => `${d.number} ${d.title}`).join('; ')}. Ask with the number.` }
}

/** The stage a change request is waiting on, and who has yet to act on it. */
function waitingOn(approvals: { stage: number; stage_label: string; action: string; approver_user_id: string }[]) {
  const pending = approvals.filter((a) => a.action === 'pending')
  if (!pending.length) return null
  const stage = Math.min(...pending.map((a) => a.stage))
  return { stage, label: pending.find((a) => a.stage === stage)!.stage_label, ids: pending.filter((a) => a.stage === stage).map((a) => a.approver_user_id) }
}

// ── tools ───────────────────────────────────────────────────────────────────────────────────

/** Where a section opens in the app */
const sectionHref = (documentId: string, number: string | null) => `/library/${documentId}${number ? `#s-${number}` : ''}`

const searchSops = tool({
  def: {
    name: 'search_sops',
    description: 'Searches the workspace’s SOPs, policies and other controlled documents by meaning and by exact words, and returns the best-matching sections as citable search results; each result’s title ends with its section id. Search before answering anything about what a document says, requires or allows, and search again with other words if the results don’t answer the question. A question in plain words works; so do key terms.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, e.g. "how long customers have to ask for a refund"' },
        limit: { type: 'integer', description: 'How many sections to return (default 6, at most 12)' },
      },
      required: ['query'],
    },
  },
  schema: z.object({ query: z.string().trim().min(1).max(500), limit: z.number().int().min(1).max(12).optional() }),
  label: (i) => `Searching SOPs for “${clip(i.query, 80)}”`,
  async run({ query, limit = 6 }, ctx) {
    // Bring the index up to date first (bounded): edits since the last search count by meaning too
    try {
      await syncIndex(ctx.orgId, { budgetMs: 6_000, maxSections: 240, signal: ctx.signal })
    } catch (e: any) {
      if (ctx.signal?.aborted) throw e
      console.warn('[search] index sync failed; searching what is indexed', e?.message)
    }
    const { hits, semantic } = await searchSections(ctx.who.db as any, ctx.orgId, query, limit, ctx.signal)
    if (!hits.length) return `No SOP sections match “${query}”. Try other words, or say the documents don’t cover it.`

    // When each document's current version took effect (or will)
    const { data: docs } = await ctx.who.db.from('document').select('id, current_version, document_version(version, effective_on)').in('id', [...new Set(hits.map((h) => h.documentId))])
    const effective = new Map((docs ?? []).map((d: any) => [d.id, (d.document_version as any[]).find((v) => v.version === d.current_version)?.effective_on as string | undefined]))

    // A tool result holding search results may hold nothing else, so each title carries its section id
    // (the page drops it when showing a citation)
    if (!semantic) console.warn('[search] answered by words only')
    return hits.map((h): Anthropic.SearchResultBlockParam => {
      const on = effective.get(h.documentId)
      const status = h.documentStatus === 'draft' ? ' (draft — not in force)' : on && on > ctx.today ? ` (this version takes effect ${on}; the previous version applies until then)` : ''
      // Whole sections when they fit, so nothing is quoted out of context; for a long one, the closest passage
      const text = h.body.length <= CHARS.section ? h.body : h.passage ? `[Excerpt from a long section]\n${passageBody(h.passage)}` : clip(h.body, CHARS.section)
      return {
        type: 'search_result',
        source: sectionHref(h.documentId, h.number),
        title: `${h.documentNumber} ${h.documentTitle} — ${sectionLabel(h)}${status} [section_id ${h.sectionId}]`,
        content: [{ type: 'text', text: text.trim() || '(This section has no text; its subsections hold the content.)' }],
        citations: { enabled: true },
      }
    })
  },
})


const SOURCE_NAME: Record<string, string> = { slack: 'Slack', teams: 'Teams', meeting: 'a meeting', zoom: 'a Zoom meeting', google_meet: 'a Google Meet call', transcript: 'a transcript' }
const said = (m: { author_name: string; sent_at: string; body: string }) => `${m.author_name} (${m.sent_at.slice(0, 16).replace('T', ' ')} UTC): ${m.body}`

const searchConversations = tool({
  def: {
    name: 'search_conversations',
    description: 'Searches the Slack messages and meeting transcripts Sopee keeps, by meaning and by exact words: only the channels the workspace switched on and the meetings and transcripts it added. Returns each matching conversation as a citable search result, its lines prefixed with who said them and when. Use it for what was said or agreed in chat or a meeting, by whom and when; decisions Sopee already found come from list_decisions.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, e.g. "who agreed to replace damaged items instead of refunding"' },
        limit: { type: 'integer', description: 'How many conversations to return (default 5, at most 10)' },
      },
      required: ['query'],
    },
  },
  schema: z.object({ query: z.string().trim().min(1).max(500), limit: z.number().int().min(1).max(10).optional() }),
  label: (i) => `Searching Slack and meetings for “${clip(i.query, 80)}”`,
  async run({ query, limit = 5 }, ctx) {
    try {
      await syncMessageIndex(ctx.orgId, { budgetMs: 4_000, maxMessages: 400, signal: ctx.signal })
    } catch (e: any) {
      if (ctx.signal?.aborted) throw e
      console.warn('[search] message index sync failed; searching what is indexed', e?.message)
    }
    const { hits } = await searchMessages(ctx.who.db as any, ctx.orgId, query, 30, { signal: ctx.signal })
    const order = [...new Set(hits.map((h) => h.conversationId))].slice(0, limit)
    if (!order.length) return `No kept Slack messages or meeting transcripts match “${query}”. Only the channels the workspace switched on and the meetings and transcripts it added are kept.`

    const { data: lines } = await ctx.who.db.from('message').select('id, conversation_id, author_name, sent_at, body').in('conversation_id', order).order('sent_at').limit(2_000)
    const matched = new Set(hits.map((h) => h.messageId))
    return order.map((id): Anthropic.SearchResultBlockParam => {
      const hit = hits.find((h) => h.conversationId === id)!
      const all = (lines ?? []).filter((l) => l.conversation_id === id)
      // The matching lines with one line either side, so each reads in context
      const keep = new Set<number>()
      all.forEach((l, i) => { if (matched.has(l.id)) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < all.length) keep.add(j) })
      const text = clip([...keep].sort((a, b) => a - b).map((i) => said(all[i]!)).join('\n'), CHARS.text)
      const where = hit.source === 'slack' || hit.source === 'teams' ? `${hit.channel} in ${SOURCE_NAME[hit.source]}` : hit.title || hit.channel || SOURCE_NAME[hit.source] || 'a conversation'
      return {
        type: 'search_result',
        source: hit.meetingId ? `/meetings/${hit.meetingId}` : hit.externalUrl ?? `/decisions?focus=${encodeURIComponent(hit.channel)}`,
        title: `${where} — ${hit.sentAt.slice(0, 10)}`,
        content: [{ type: 'text', text: text || said({ author_name: hit.authorName, sent_at: hit.sentAt, body: hit.body }) }],
        citations: { enabled: true },
      }
    })
  },
})


const getSop = tool({
  def: {
    name: 'get_sop',
    description: 'Reads one document in full: its current text section by section (with section ids), owner, department, current version and when it took effect, next review date, whether staff must acknowledge it, and open change requests.',
    input_schema: {
      type: 'object',
      properties: { document: { type: 'string', description: 'Document number (OPS-014), id, or part of its title' } },
      required: ['document'],
    },
  },
  schema: z.object({ document: z.string().trim().min(1).max(200) }),
  label: (i) => `Reading ${i.document}`,
  async run({ document }, ctx) {
    const { doc, note } = await findDocument(ctx, document, 'id, number, title, status, doc_type, current_version, next_review_on, requires_acknowledgment, owner_user_id, archived_at, archive_reason, department(name, code), document_section(id, ordinal, number, heading, depth, body), document_version(version, label, effective_on)')
    if (!doc) return note!
    const people = await ctx.people()
    const { data: open } = await ctx.who.db.from('revision').select('ref, title, status').eq('document_id', doc.id).in('status', ['pending', 'changes_requested'])
    const current = (doc.document_version as any[]).find((v) => v.version === doc.current_version)
    const sections = [...(doc.document_section as any[])].sort((a, b) => a.ordinal - b.ordinal)
    const head = [
      `${doc.number} · ${doc.title}`,
      `Type: ${doc.doc_type} · Status: ${docStatus(doc.status)} · Department: ${doc.department?.name ?? 'none'} · Owner: ${people.get(doc.owner_user_id)?.name ?? 'nobody'}`,
      current ? `Current version: ${current.label} · ${current.effective_on > ctx.today ? `takes effect ${current.effective_on}` : `in effect since ${current.effective_on}`}` : 'Not published yet',
      `Next review: ${doc.next_review_on ?? 'not scheduled'} · Staff must acknowledge it: ${doc.requires_acknowledgment ? 'yes' : 'no'}`,
      doc.archived_at ? `Archived: ${doc.archive_reason ?? ''}` : '',
      `Open change requests: ${open?.length ? open.map((r) => `${r.ref} “${r.title}” (${r.status === 'pending' ? 'in review' : 'changes requested'})`).join('; ') : 'none'}`,
      `Link: /library/${doc.id}`,
    ].filter(Boolean).join('\n')
    let body = ''
    for (const s of sections) {
      const block = `\n\n${'#'.repeat(Math.min((s.depth ?? 0) + 2, 6))} ${sectionLabel(s)} [section_id ${s.id}]\n${s.body}`
      if (body.length + block.length > CHARS.document) {
        body += `\n\n[${sections.length - sections.indexOf(s)} more sections not shown: the document is long. Use search_sops to find a specific section.]`
        break
      }
      body += block
    }
    return head + (sections.length ? body : '\n\nThis document has no sections yet.')
  },
})

const listChangeRequests = tool({
  def: {
    name: 'list_change_requests',
    description: 'Lists change requests (proposed edits to SOPs, numbered REV-…), newest first, with who each is waiting on.',
    input_schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['open', 'published', 'rejected', 'all'], description: 'open (default): in review or sent back for changes' },
        waiting_on_me: { type: 'boolean', description: 'Only those waiting on the person asking' },
        document: { type: 'string', description: 'Only this document (number, id or title)' },
        limit: { type: 'integer', description: 'Default 15, at most 50' },
      },
    },
  },
  schema: z.object({
    status: z.enum(['open', 'published', 'rejected', 'all']).optional(),
    waiting_on_me: z.boolean().optional(),
    document: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  label: (i) => (i.waiting_on_me ? 'Checking what’s waiting on you' : 'Listing change requests'),
  async run({ status = 'open', waiting_on_me, document, limit = 15 }, ctx) {
    let q = ctx.who.db.from('revision')
      .select('ref, title, status, kind, change_type, effective_on, created_at, published_at, proposed_by, document(id, number, title), approval(stage, stage_label, action, approver_user_id)')
      .eq('org_id', ctx.orgId).order('created_at', { ascending: false }).limit(200)
    if (status === 'open') q = q.in('status', ['pending', 'changes_requested'])
    else if (status !== 'all') q = q.eq('status', status)
    else q = q.neq('status', 'draft')
    if (document) {
      const { doc, note } = await findDocument(ctx, document, 'id')
      if (!doc) return note!
      q = q.eq('document_id', doc.id)
    }
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const people = await ctx.people()
    let rows = (data ?? []) as any[]
    if (waiting_on_me) rows = rows.filter((r) => waitingOn(r.approval)?.ids.includes(ctx.who.userId))
    if (!rows.length) return 'No change requests match.'
    const shown = rows.slice(0, limit)
    return shown.map((r) => {
      const w = waitingOn(r.approval)
      const state = r.status === 'pending' ? 'in review' : r.status === 'changes_requested' ? 'sent back for changes' : r.status
      return [
        `${r.ref} “${r.title}” — ${r.document?.number ?? ''} ${r.document?.title ?? ''}`,
        `  ${state}${w && r.status === 'pending' ? ` · step ${w.stage} (${w.label}) waiting on ${w.ids.map((id: string) => people.get(id)?.name ?? 'someone').join(', ')}` : ''}`,
        `  ${r.change_type ? `${r.change_type} change · ` : ''}proposed ${String(r.created_at).slice(0, 10)}${r.proposed_by ? ` by ${people.get(r.proposed_by)?.name ?? 'someone'}` : ' by Sopee from a decision'}${r.effective_on ? ` · takes effect ${r.effective_on}` : ''}${r.published_at ? ` · published ${String(r.published_at).slice(0, 10)}` : ''}`,
        `  Link: /review/${r.ref}`,
      ].join('\n')
    }).join('\n') + (rows.length > shown.length ? `\n(${rows.length - shown.length} more not shown)` : '')
  },
})

const getChangeRequest = tool({
  def: {
    name: 'get_change_request',
    description: 'Reads one change request: the current and proposed text, the reason, the decision it came from, and every approval step with who acted and their notes.',
    input_schema: { type: 'object', properties: { ref: { type: 'string', description: 'e.g. REV-4288' } }, required: ['ref'] },
  },
  schema: z.object({ ref: z.string().trim().min(1).max(40) }),
  label: (i) => `Reading ${i.ref.toUpperCase()}`,
  async run({ ref }, ctx) {
    const { data: r } = await ctx.who.db.from('revision')
      .select('ref, title, status, kind, rationale, before, after, change_type, effective_on, created_at, published_at, proposed_by, document(id, number, title), document_section(number, heading), decision(ref, summary), approval(stage, stage_label, mode, action, approver_user_id, acted_at, acted_by, note)')
      .eq('org_id', ctx.orgId).ilike('ref', ref.trim()).maybeSingle()
    if (!r) return `There is no change request ${ref}.`
    const x = r as any
    const people = await ctx.people()
    const steps = [...(x.approval as any[])].sort((a, b) => a.stage - b.stage).map((a) =>
      `  Step ${a.stage} (${a.stage_label}): ${people.get(a.approver_user_id)?.name ?? 'someone'} — ${a.action.replace('_', ' ')}${a.acted_at ? ` ${String(a.acted_at).slice(0, 10)}` : ''}${a.acted_by && a.acted_by !== a.approver_user_id ? ` (by ${people.get(a.acted_by)?.name ?? 'someone'})` : ''}${a.note ? ` — “${a.note}”` : ''}`)
    return [
      `${x.ref} “${x.title}” — ${x.status}`,
      `Document: ${x.document?.number} ${x.document?.title} · ${x.kind === 'document' ? 'whole new version' : x.document_section ? sectionLabel(x.document_section) : 'a section a later version removed'}`,
      `Proposed ${String(x.created_at).slice(0, 10)} by ${x.proposed_by ? people.get(x.proposed_by)?.name ?? 'someone' : 'Sopee, from a decision'}${x.change_type ? ` · ${x.change_type} change` : ''}${x.effective_on ? ` · takes effect ${x.effective_on}` : ''}${x.published_at ? ` · published ${String(x.published_at).slice(0, 10)}` : ''}`,
      x.decision ? `From decision ${x.decision.ref}: ${x.decision.summary}` : '',
      x.rationale ? `Reason: ${x.rationale}` : '',
      'Approvals:', ...(steps.length ? steps : ['  none']),
      `Link: /review/${x.ref}`,
      `\nCurrent text:\n${clip(x.before ?? '', CHARS.text) || '(empty)'}`,
      `\nProposed text:\n${clip(x.after ?? '', CHARS.text)}`,
    ].filter(Boolean).join('\n')
  },
})

const listDecisions = tool({
  def: {
    name: 'list_decisions',
    description: 'Lists decisions Sopee detected in Slack, Teams and meetings (numbered DEC-…), newest first, with confidence, status and any change request drafted from each.',
    input_schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['open', 'detected', 'matched', 'drafted', 'pending', 'approved', 'rejected', 'dismissed', 'all'], description: 'open (default): not yet approved, rejected or dismissed' },
        query: { type: 'string', description: 'What the decision is about; matched on words, best match first' },
        limit: { type: 'integer', description: 'Default 15, at most 50' },
      },
    },
  },
  schema: z.object({
    status: z.enum(['open', 'detected', 'matched', 'drafted', 'pending', 'approved', 'rejected', 'dismissed', 'all']).optional(),
    query: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  label: (i) => (i.query ? `Looking for decisions about “${i.query}”` : 'Listing decisions'),
  async run({ status = 'open', query, limit = 15 }, ctx) {
    let q = ctx.who.db.from('decision').select('id, ref, summary, detail, confidence, status, impacted_teams, detected_at, conversation(source, channel)')
      .eq('org_id', ctx.orgId).order('detected_at', { ascending: false }).limit(query ? 300 : limit)
    if (status === 'open') q = q.not('status', 'in', '(approved,rejected,dismissed)')
    else if (status !== 'all') q = q.eq('status', status)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    let rows = (data ?? []) as any[]
    // Words, not a phrase: "refund 14 days" finds "Reduce the refund window to 14 days". Best overlap first.
    if (query) {
      const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}$%]{2,}/gu) ?? [])].filter((t) => !STOP.has(t))
      const score = (d: any) => {
        const hay = `${d.ref} ${d.summary} ${d.detail ?? ''} ${(d.impacted_teams ?? []).join(' ')}`.toLowerCase()
        return terms.reduce((n, t) => n + (hay.includes(t.length > 4 ? t.slice(0, -1) : t) ? 1 : 0), 0)
      }
      rows = rows.map((d) => ({ d, n: score(d) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.d)
    }
    rows = rows.slice(0, limit)
    if (!rows.length) return query ? `No ${status === 'all' ? '' : `${status} `}decisions mention “${query}”. Try other words, or status "all".` : 'No decisions match.'
    const { data: revs } = await ctx.who.db.from('revision').select('ref, decision_id').in('decision_id', rows.map((d) => d.id))
    return rows.map((d) => {
      const drafted = (revs ?? []).filter((r) => r.decision_id === d.id).map((r) => r.ref)
      return `${d.ref} ${d.summary}\n  ${d.status} · ${Math.round(Number(d.confidence) * 100)}% confident · ${d.conversation?.source ?? ''} ${d.conversation?.channel ?? ''} · ${String(d.detected_at).slice(0, 10)}${d.impacted_teams?.length ? ` · teams: ${d.impacted_teams.join(', ')}` : ''}${drafted.length ? ` · change requests: ${drafted.join(', ')}` : ''}`
    }).join('\n')
  },
})

/** Words too common to tell decisions apart */
const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'for', 'in', 'on', 'at', 'is', 'be', 'we', 'our', 'about', 'with', 'from', 'by', 'that', 'this', 'it', 'as', 'decision', 'decided', 'decide'])

const getDecision = tool({
  def: {
    name: 'get_decision',
    description: 'Reads one decision with the conversation it came from: who said what, with their job titles, and which messages are the evidence. Use it to judge whether something was actually decided, and by whom, or only suggested.',
    input_schema: { type: 'object', properties: { ref: { type: 'string', description: 'e.g. DEC-1021' } }, required: ['ref'] },
  },
  schema: z.object({ ref: z.string().trim().min(1).max(40) }),
  label: (i) => `Reading ${i.ref.toUpperCase()}`,
  async run({ ref }, ctx) {
    const { data: d } = await ctx.who.db.from('decision')
      .select('id, ref, summary, detail, confidence, status, impacted_teams, detected_at, conversation_id, decision_evidence(message_id), conversation(source, channel, title, external_url, content_deleted_at, content_deleted_note)')
      .eq('org_id', ctx.orgId).ilike('ref', ref.trim()).maybeSingle()
    if (!d) return `There is no decision ${ref}.`
    const x = d as any
    const evidence = new Set((x.decision_evidence as any[]).map((e) => e.message_id))
    const [{ data: msgs }, { data: revs }] = await Promise.all([
      ctx.who.db.from('message').select('id, author_name, author_title, body, sent_at').eq('conversation_id', x.conversation_id).order('sent_at').limit(200),
      ctx.who.db.from('revision').select('ref, title, status').eq('decision_id', x.id),
    ])
    const all = (msgs ?? []) as any[]
    // The evidence and a few messages either side of it
    const marks = all.map((m, i) => (evidence.has(m.id) ? i : -1)).filter((i) => i >= 0)
    const keep = all.filter((_, i) => !marks.length ? i < 30 : marks.some((k) => Math.abs(k - i) <= 4))
    const convo = x.conversation
    return [
      `${x.ref} ${x.summary}`,
      `Status: ${x.status} · ${Math.round(Number(x.confidence) * 100)}% confident · detected ${String(x.detected_at).slice(0, 10)}${x.impacted_teams?.length ? ` · teams: ${x.impacted_teams.join(', ')}` : ''}`,
      x.detail ? `Why Sopee flagged it: ${x.detail}` : '',
      `Source: ${convo?.source ?? ''} ${convo?.channel ?? ''}${convo?.title ? ` — ${convo.title}` : ''}${convo?.external_url ? ` (${convo.external_url})` : ''}`,
      `Change requests drafted from it: ${revs?.length ? revs.map((r) => `${r.ref} (${r.status})`).join(', ') : 'none'}`,
      `Link: /decisions/${x.ref}`,
      convo?.content_deleted_at ? `\nThe conversation’s text was deleted (${convo.content_deleted_note ?? 'retention'}).` : `\nConversation (★ marks the evidence):\n${keep.map((m) => `${evidence.has(m.id) ? '★ ' : '  '}${m.author_name}${m.author_title ? ` (${m.author_title})` : ''}, ${String(m.sent_at).slice(0, 16).replace('T', ' ')}: ${clip(m.body, 1500)}`).join('\n') || '  (no messages)'}`,
    ].filter(Boolean).join('\n')
  },
})

const acknowledgments = tool({
  def: {
    name: 'acknowledgment_status',
    description: 'For a document staff must acknowledge, who has read and signed its current version and who hasn’t.',
    input_schema: { type: 'object', properties: { document: { type: 'string', description: 'Document number, id or title' } }, required: ['document'] },
  },
  schema: z.object({ document: z.string().trim().min(1).max(200) }),
  label: (i) => `Checking who has acknowledged ${i.document}`,
  async run({ document }, ctx) {
    const { doc, note } = await findDocument(ctx, document, 'id, number, title, status, current_version, requires_acknowledgment, document_version(version, label)')
    if (!doc) return note!
    if (!doc.requires_acknowledgment) return `${doc.number} ${doc.title} doesn’t ask staff to acknowledge it.`
    if (doc.status !== 'published') return `${doc.number} ${doc.title} isn’t published, so there is nothing to acknowledge yet.`
    const label = (doc.document_version as any[]).find((v) => v.version === doc.current_version)?.label ?? `version ${doc.current_version}`
    const [{ data: acks }, people] = await Promise.all([
      ctx.who.db.from('document_acknowledgment').select('user_id, acknowledged_at').eq('document_id', doc.id).eq('version', doc.current_version),
      ctx.people(),
    ])
    const done = new Map((acks ?? []).filter((a) => a.user_id).map((a) => [a.user_id!, String(a.acknowledged_at).slice(0, 10)]))
    const all = [...people.entries()]
    const yes = all.filter(([id]) => done.has(id)), no = all.filter(([id]) => !done.has(id))
    return [
      `${doc.number} ${doc.title}, version ${label}: ${yes.length} of ${all.length} members have acknowledged it.`,
      `Acknowledged: ${yes.map(([id, p]) => `${p.name} (${done.get(id)})`).join(', ') || 'nobody yet'}`,
      `Not yet: ${no.map(([, p]) => `${p.name}${p.team ? ` (${p.team})` : ''}`).join(', ') || 'nobody — everyone has'}`,
      `Link: /library/${doc.id}`,
    ].join('\n')
  },
})

/** The approval route for a change, as the server would build it now. */
async function previewRoute(ctx: ToolContext, doc: { id: string; owner_user_id: string | null; department: { name: string } | null }, changeType: ChangeType, teams: string[] | undefined, text: string) {
  const [{ data: rows }, people] = await Promise.all([
    ctx.who.db.from('approval_workflow').select('id, document_id, name, graph').eq('org_id', ctx.orgId),
    ctx.people(),
  ])
  const policy = effectivePolicy(rows ?? [])
  const routing = explain(policy, {
    documentId: doc.id, documentOwnerId: doc.owner_user_id,
    impactedTeams: teams?.length ? teams : doc.department ? [doc.department.name] : [],
    text, confidence: 1, source: 'person', changeType, proposerId: ctx.who.userId,
  }, {
    nameOf: (id) => people.get(id)?.name,
    canApprove: new Set([...people].filter(([, p]) => p.role !== 'viewer').map(([id]) => id)),
    admins: [...people].filter(([, p]) => p.role === 'owner' || p.role === 'admin').map(([id]) => id),
  })
  return {
    rule: routing.rule?.name || 'Default approvers (no rule matched)',
    stages: routing.stages.map((s) => ({ label: s.label, mode: s.mode, names: s.approvers.map((a) => people.get(a)?.name ?? 'someone'), ...(s.note ? { note: s.note } : {}) })),
  }
}
const describeRoute = (r: Awaited<ReturnType<typeof previewRoute>>) =>
  `Rule: ${r.rule}\n${r.stages.map((s, i) => `  Step ${i + 1} (${s.label}): ${s.names.join(s.mode === 'all' ? ' and ' : ' or ')}${s.note ? ` — ${s.note}` : ''}`).join('\n') || '  Nobody can approve it under the current rules; an admin needs to fix the approval rules.'}`

const approvalRoute = tool({
  def: {
    name: 'approval_route',
    description: 'Who would have to approve a change to a document, under the workspace’s approval rules as they are now, and which rule decides it.',
    input_schema: {
      type: 'object',
      properties: {
        document: { type: 'string', description: 'Document number, id or title' },
        change_type: { type: 'string', enum: Object.keys(CHANGE_TYPES), description: 'policy: what people must do; procedure: how they do it; contact: names, numbers, links; wording: no change in meaning' },
        teams: { type: 'array', items: { type: 'string' }, description: 'Teams affected, if not just the document’s department' },
      },
      required: ['document', 'change_type'],
    },
  },
  schema: z.object({ document: z.string().trim().min(1).max(200), change_type: z.enum(['policy', 'procedure', 'contact', 'wording']), teams: z.array(z.string().trim().min(1).max(60)).max(12).optional() }),
  label: (i) => `Checking who approves changes to ${i.document}`,
  async run({ document, change_type, teams }, ctx) {
    const { doc, note } = await findDocument(ctx, document, 'id, number, title, owner_user_id, department(name)')
    if (!doc) return note!
    return `A ${change_type} change to ${doc.number} ${doc.title}, proposed by ${ctx.who.name || 'you'}:\n${describeRoute(await previewRoute(ctx, doc, change_type, teams, ''))}`
  },
})

const listMembers = tool({
  def: {
    name: 'list_members',
    description: 'People in the workspace with their job title, team and Sopee role (owner, admin, approver, viewer).',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Part of a name, title or team' } } },
  },
  schema: z.object({ query: z.string().trim().max(100).optional() }),
  label: (i) => (i.query ? `Looking up “${i.query}”` : 'Listing members'),
  async run({ query }, ctx) {
    const q = query?.toLowerCase()
    const rows = [...(await ctx.people()).values()].filter((p) => !q || `${p.name} ${p.title} ${p.team}`.toLowerCase().includes(q))
    return rows.length ? rows.map((p) => `${p.name} — ${[p.title, p.team].filter(Boolean).join(', ') || 'no title'} · ${p.role}`).join('\n') : 'Nobody matches.'
  },
})

const proposeChange = tool({
  editorsOnly: true,
  def: {
    name: 'propose_change',
    description: 'Drafts a change to one SOP section for the person to review. It appears in the app as a card with the diff and the approvers; nothing is created until they confirm it there, and then it goes through the approval rules like any change request. Read the section first (get_sop or search_sops) and pass its section_id. new_text replaces the whole section body, so keep everything that isn’t changing word for word. Call it once per section; for a decision that affects several SOPs, draft one for each affected section.',
    input_schema: {
      type: 'object',
      properties: {
        section_id: { type: 'string', description: 'From get_sop or search_sops' },
        title: { type: 'string', description: 'What changes, in a few words (3–140 characters)' },
        rationale: { type: 'string', description: 'Why, for the approvers: the decision or reason behind it' },
        new_text: { type: 'string', description: 'The section’s full new body, in the same Markdown style as the current text' },
        change_type: { type: 'string', enum: Object.keys(CHANGE_TYPES), description: 'policy: what people must do; procedure: how they do it; contact: names, numbers, links; wording: no change in meaning' },
        effective_on: { type: 'string', description: 'YYYY-MM-DD, only if it takes effect on a later day than it is published' },
        decision_ref: { type: 'string', description: 'The decision it comes from, e.g. DEC-1021, if any' },
      },
      required: ['section_id', 'title', 'rationale', 'new_text', 'change_type'],
    },
    eager_input_streaming: true,
  },
  schema: z.object({
    section_id: z.string().regex(UUID_PATTERN, 'section_id must be a section id from get_sop or search_sops'),
    title: z.string().trim().min(3).max(140),
    rationale: z.string().trim().max(2000),
    new_text: z.string().max(50_000),
    change_type: z.enum(['policy', 'procedure', 'contact', 'wording']),
    effective_on: z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && isCalendarDay(v), 'effective_on must be a real date, YYYY-MM-DD').nullish(),
    decision_ref: z.string().trim().max(40).nullish(),
  }),
  label: (i) => `Drafting “${i.title}”`,
  async run(i, ctx, toolUseId) {
    const { data: sec } = await ctx.who.db.from('document_section')
      .select('id, number, heading, body, document(id, org_id, number, title, status, owner_user_id, department(name))')
      .eq('id', i.section_id).maybeSingle()
    const doc = (sec as any)?.document
    if (!sec || !doc || doc.org_id !== ctx.orgId) return 'That section doesn’t exist (or the person can’t see it). Look it up again with search_sops or get_sop.'
    if (doc.status === 'archived') return `${doc.number} is archived, so it can’t be changed until someone restores it.`
    if (i.new_text.trim() === sec.body.trim()) return 'new_text is the same as the current section, so there is nothing to propose.'
    if (i.effective_on && i.effective_on < ctx.today) return `effective_on (${i.effective_on}) is in the past; today is ${ctx.today}. Leave it out to take effect when published.`
    let decision: { id: string; ref: string } | null = null
    if (i.decision_ref) {
      const { data } = await ctx.who.db.from('decision').select('id, ref').eq('org_id', ctx.orgId).ilike('ref', i.decision_ref).maybeSingle()
      if (!data) return `There is no decision ${i.decision_ref}. Leave decision_ref out, or use list_decisions to find it.`
      decision = data
    }
    const [route, { data: open }] = await Promise.all([
      previewRoute(ctx, doc, i.change_type, undefined, [i.title, i.rationale, i.new_text].join('\n')),
      ctx.who.db.from('revision').select('ref').eq('section_id', sec.id).in('status', ['pending', 'changes_requested']),
    ])
    const proposal: AssistantProposal = {
      id: toolUseId, sectionId: sec.id, documentId: doc.id, documentNumber: doc.number, documentTitle: doc.title, section: sectionLabel(sec),
      title: i.title, rationale: i.rationale, before: sec.body, after: i.new_text, changeType: i.change_type, effectiveOn: i.effective_on ?? null,
      decisionId: decision?.id ?? null, decisionRef: decision?.ref ?? null, route, openOnSection: (open ?? []).map((r) => r.ref),
    }
    ctx.emit({ t: 'proposal', proposal })
    return [
      `Shown to the person as a draft for ${doc.number} ${sectionLabel(sec)}. Nothing has been created: they will confirm or discard it in the app.`,
      `If confirmed, it would go to:\n${describeRoute(route)}`,
      proposal.openOnSection.length ? `Note: ${proposal.openOnSection.join(', ')} already ${proposal.openOnSection.length > 1 ? 'propose' : 'proposes'} changes to this section; mention it.` : '',
    ].filter(Boolean).join('\n')
  },
})

const ALL = [searchSops, searchConversations, getSop, listChangeRequests, getChangeRequest, listDecisions, getDecision, acknowledgments, approvalRoute, listMembers, proposeChange] as ToolSpec<z.ZodTypeAny>[]

/** The tools this person may use, in a fixed order (it keeps the prompt cache stable). */
export function toolsFor(canEdit: boolean) {
  const list = ALL.filter((t) => canEdit || !t.editorsOnly)
  return { defs: list.map((t) => t.def), byName: new Map(list.map((t) => [t.def.name, t])) }
}
