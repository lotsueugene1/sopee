import { describe, expect, it } from 'vitest'
import { contextText, type AssistantProposal } from '#shared/assistant'
import {
  answerHtml, answerMarkdown, answerPlain, answerSources, applyEvent, cleanTitle, groupConversations, provisionalTitle, type AssistantTurn,
} from '~~/app/utils/assistant'
import { systemPrompt } from '~~/server/services/assistant/prompt'
import { rosterOf, toolsFor } from '~~/server/services/assistant/tools'
import { chunkText, passageBody, passageContent } from '~~/server/services/retrieval/chunk'

const turn = (): AssistantTurn => ({ id: 't1', role: 'assistant', parts: [], status: 'streaming' })
const cite = (title: string, text: string, source = '/library/d1#s-3.2') => ({ source, title, text })

describe('chunkText', () => {
  it('has no passages for a blank section', () => {
    expect(chunkText('   \n\n ')).toEqual([])
  })

  it('keeps a short section whole', () => {
    expect(chunkText('Customers may request a refund within 30 days.')).toEqual(['Customers may request a refund within 30 days.'])
  })

  it('splits a long section on paragraphs and sentences, losing nothing', () => {
    const sentences = Array.from({ length: 60 }, (_, i) => `Rule ${i} says staff must log every refund over ${i * 10} dollars in the ledger.`)
    const body = [sentences.slice(0, 20).join(' '), sentences.slice(20, 40).join(' '), sentences.slice(40).join(' ')].join('\n\n')
    const chunks = chunkText(body, { target: 600, overlap: 120 })
    expect(chunks.length).toBeGreaterThan(3)
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(600 + 120 + 2)
    for (const s of sentences) expect(chunks.some((c) => c.includes(s))).toBe(true)
  })

  it('overlaps consecutive passages so boundary sentences have context', () => {
    const body = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join('\n\n')
    const [a, b] = chunkText(body, { target: 300, overlap: 80 })
    const tail = a!.slice(-40).split(' ').slice(1).join(' ')
    expect(b!.startsWith(tail.slice(0, 10)) || b!.includes(tail.slice(-20))).toBe(true)
  })

  it('cuts a run-on sentence that is longer than a passage', () => {
    const chunks = chunkText('x'.repeat(2000), { target: 500, overlap: 0 })
    expect(chunks.every((c) => c.length <= 502)).toBe(true)
    expect(chunks.join('').replace(/\s/g, '')).toHaveLength(2000)
  })
})

describe('passageContent / passageBody', () => {
  const doc = { number: 'SUP-001', title: 'Customer Refund Policy' }
  it('puts the document and section in front of the passage, and takes them off again', () => {
    for (const section of [{ number: '3.2', heading: 'Refund eligibility' }, { number: null, heading: 'Scope' }, { number: null, heading: null }]) {
      const content = passageContent(doc, section, 'Customers may request a refund within 30 days.\n\nSecond paragraph.')
      expect(content.startsWith('SUP-001 Customer Refund Policy')).toBe(true)
      expect(passageBody(content)).toBe('Customers may request a refund within 30 days.\n\nSecond paragraph.')
    }
  })
})

describe('applyEvent', () => {
  it('builds an answer from streamed events', () => {
    const t = turn()
    applyEvent(t, { t: 'text', d: 'Let me check.' })
    applyEvent(t, { t: 'tool', id: 'u1', name: 'search_sops', label: 'Searching SOPs for “refund”' })
    applyEvent(t, { t: 'tool_done', id: 'u1', ok: true })
    applyEvent(t, { t: 'block' })
    applyEvent(t, { t: 'text', d: 'Customers have ' })
    applyEvent(t, { t: 'block' })
    applyEvent(t, { t: 'cite', c: cite('SUP-001 Customer Refund Policy — §3.2 Refund eligibility [section_id abc]', 'Customers may request a refund within 30 days.') })
    applyEvent(t, { t: 'text', d: '30 days.' })
    expect(t.parts.map((p) => p.kind)).toEqual(['text', 'tool', 'text', 'text'])
    expect(t.parts[1]).toMatchObject({ kind: 'tool', state: 'ok' })
    expect(t.parts[2]).toMatchObject({ kind: 'text', text: 'Customers have ', afterTool: true, cites: [] })
    expect(t.parts[3]).toMatchObject({ kind: 'text', text: '30 days.', afterTool: false })
    expect((t.parts[3] as any).cites).toHaveLength(1)
  })

  it('adds drafted changes as open cards', () => {
    const t = turn()
    applyEvent(t, { t: 'proposal', proposal: { id: 'u2', title: 'Refund window to 14 days' } as AssistantProposal })
    expect(t.parts[0]).toMatchObject({ kind: 'proposal', state: 'open' })
  })
})

describe('answer sources and text', () => {
  const parts = (): AssistantTurn['parts'] => [
    { kind: 'text', text: 'Here is what the refund policy says about how long customers have, and which refunds a support agent can approve without asking a team lead first, as the policy stands in the published version as of today.', cites: [], afterTool: false },
    { kind: 'tool', id: 'u1', label: 'Searching', state: 'ok' },
    { kind: 'text', text: 'Refunds within **30 days**. ', cites: [cite('SUP-001 Refunds — §3.2 Eligibility [section_id a]', 'within 30 days')], afterTool: true },
    { kind: 'text', text: 'Over $250 needs a team lead.', cites: [cite('SUP-001 Refunds — §3.4 Processing [section_id b]', 'Larger refunds require a team lead.', '/library/d1#s-3.4'), cite('SUP-001 Refunds — §3.2 Eligibility [section_id a]', 'within 30 days')], afterTool: false },
  ]

  it('numbers sources in order of first citation, once each, without section ids', () => {
    const s = answerSources(parts())
    expect(s.map((x) => [x.n, x.title])).toEqual([[1, 'SUP-001 Refunds · §3.2 Eligibility'], [2, 'SUP-001 Refunds · §3.4 Processing']])
    expect(s[0]!.quotes).toEqual(['within 30 days'])
  })

  it('marks cited passages with their source numbers and starts a paragraph after a lookup', () => {
    const html = answerHtml(parts(), 't1')
    expect(html).toContain('as of today.</p>')
    expect(html).toMatch(/<strong>30 days<\/strong>\.<sup class="sp-cite"><a href="#src-t1-1"[^>]*>1<\/a><\/sup>/)
    expect(html).toMatch(/team lead\.<sup class="sp-cite"><a href="#src-t1-2"[^>]*>2<\/a><\/sup><sup class="sp-cite"><a href="#src-t1-1"/)
  })

  it('leaves out a short line announcing a lookup, but keeps real text before one', () => {
    const html = answerHtml([
      { kind: 'text', text: 'Let me look that up.', cites: [], afterTool: false },
      { kind: 'tool', id: 'u1', label: 'Searching', state: 'ok' },
      { kind: 'text', text: 'Refunds take 30 days.', cites: [], afterTool: true },
      { kind: 'tool', id: 'u2', label: 'Drafting', state: 'ok' },
      { kind: 'text', text: 'Drafted it.', cites: [], afterTool: true },
    ], 't1')
    expect(html).not.toContain('Let me look')
    expect(html).not.toContain('Refunds take 30 days')
    expect(html).toContain('Drafted it.')
    const cited = answerHtml([
      { kind: 'text', text: 'Refunds take 30 days.', cites: [cite('SUP-001 — §3.2 [section_id a]', '30 days')], afterTool: false },
      { kind: 'tool', id: 'u1', label: 'Drafting', state: 'ok' },
    ], 't1')
    expect(cited).toContain('Refunds take 30 days.')
  })

  it('escapes HTML in the answer', () => {
    const html = answerHtml([{ kind: 'text', text: 'Hi <script>alert(1)</script> [x](javascript:alert(1))', cites: [], afterTool: false }], 't1')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('javascript:')
  })

  it('drops the section id from a title', () => {
    expect(cleanTitle('OPS-014 SOP — §1 Purpose [section_id 6f1c]')).toBe('OPS-014 SOP · §1 Purpose')
  })
})

describe('copying an answer and what follow-ups see', () => {
  const t = turn()
  applyEvent(t, { t: 'text', d: 'Let me look that up.' })
  applyEvent(t, { t: 'tool', id: 'u1', name: 'search_sops', label: 'Searching the SOPs' })
  applyEvent(t, { t: 'tool_done', id: 'u1', ok: true })
  applyEvent(t, { t: 'block' })
  applyEvent(t, { t: 'text', d: 'Customers have 30 days.' })
  applyEvent(t, { t: 'cite', c: cite('SUP-001 Customer Refund Policy — §3.2 Refunds [section_id 9f]', 'within 30 days') })
  applyEvent(t, { t: 'block' })
  applyEvent(t, { t: 'text', d: ' Over $250 needs a team lead.' })

  it('keeps the tool name for feedback', () => {
    expect(t.parts[1]).toMatchObject({ kind: 'tool', name: 'search_sops' })
  })

  it('copies as Markdown with numbered sources and full links, without the narration', () => {
    const md = answerMarkdown(t.parts, 'https://app.example')
    expect(md).not.toContain('Let me look')
    expect(md).toContain('Customers have 30 days.[1]')
    expect(md).toContain('[1] SUP-001 Customer Refund Policy · §3.2 Refunds: https://app.example/library/d1#s-3.2')
    expect(md).not.toContain('section_id')
  })

  it('copies a source outside Sopee with its own link', () => {
    const u = turn()
    applyEvent(u, { t: 'text', d: 'James approved it.' })
    applyEvent(u, { t: 'cite', c: { source: 'https://slack.com/app_redirect?team=T1&channel=C1', title: '#support-ops in Slack — 2026-12-09', text: 'James Chen: Approved.' } })
    expect(answerMarkdown(u.parts, 'https://app.example')).toContain('[1] #support-ops in Slack · 2026-12-09: https://slack.com/app_redirect?team=T1&channel=C1')
  })

  it('gives follow-up suggestions the words alone', () => {
    expect(answerPlain(t.parts)).toBe('Customers have 30 days. Over $250 needs a team lead.')
  })
})

describe('conversation list', () => {
  const now = new Date(2026, 11, 9, 15, 0)
  const at = (daysAgo: number) => new Date(2026, 11, 9 - daysAgo, 9, 0).toISOString()
  it('puts pinned first, then groups by how recently each was used', () => {
    const groups = groupConversations([
      { id: 'a', title: 'A', pinned: false, updatedAt: at(0) },
      { id: 'b', title: 'B', pinned: false, updatedAt: at(1) },
      { id: 'c', title: 'C', pinned: true, updatedAt: at(40) },
      { id: 'd', title: 'D', pinned: false, updatedAt: at(3) },
      { id: 'e', title: 'E', pinned: false, updatedAt: at(12) },
      { id: 'f', title: 'F', pinned: false, updatedAt: at(90) },
    ], now)
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id).join('')])).toEqual([
      ['Pinned', 'c'], ['Today', 'a'], ['Yesterday', 'b'], ['Previous 7 days', 'd'], ['Previous 30 days', 'e'], ['Older', 'f'],
    ])
  })

  it('titles a new conversation from its question, cut at a word', () => {
    expect(provisionalTitle('  How long   do customers have? ')).toBe('How long do customers have?')
    const long = provisionalTitle('Which of our standard operating procedures mention the refund window for wholesale customers?')
    expect(long.length).toBeLessThanOrEqual(61)
    expect(long.endsWith('…')).toBe(true)
    expect(long).not.toMatch(/\s…$/)
  })
})

describe('attached items', () => {
  it('tells the model what each is and how to read it', () => {
    const text = contextText([
      { kind: 'document', id: 'doc-1', ref: 'SUP-001', label: 'Customer Refund Policy' },
      { kind: 'decision', id: 'dec-1', ref: 'DEC-1042', label: 'Refund window is 14 days' },
    ])
    expect(text).toContain('document SUP-001 “Customer Refund Policy” (read it with get_sop, document "doc-1")')
    expect(text).toContain('decision DEC-1042')
    expect(text).toContain('get_decision')
    expect(text).toContain('they mean these')
  })
})

describe('assistant tools', () => {
  it('gives viewers no way to propose changes', () => {
    expect(toolsFor(false).byName.has('propose_change')).toBe(false)
    expect(toolsFor(true).byName.has('propose_change')).toBe(true)
  })

  it('keeps the tool list in a fixed order (stable prompt cache)', () => {
    expect(toolsFor(true).defs.map((d) => d.name)).toEqual(toolsFor(true).defs.map((d) => d.name))
    expect(toolsFor(true).defs[0]!.name).toBe('search_sops')
  })

  it('validates drafted changes before anything runs', () => {
    const schema = toolsFor(true).byName.get('propose_change')!.schema
    const ok = { section_id: '6f1c2a3b-1111-4222-8333-944455556666', title: 'Refund window to 14 days', rationale: 'DEC-1021', new_text: 'Customers may request a refund within 14 days.', change_type: 'policy' }
    expect(schema.safeParse(ok).success).toBe(true)
    expect(schema.safeParse({ ...ok, section_id: '3.2' }).success).toBe(false)
    expect(schema.safeParse({ ...ok, change_type: 'major' }).success).toBe(false)
    expect(schema.safeParse({ ...ok, effective_on: '2027-02-30' }).success).toBe(false)
    expect(schema.safeParse({ ...ok, effective_on: '2027-01-01' }).success).toBe(true)
    expect(schema.safeParse({ ...ok, title: 'x' }).success).toBe(false)
  })

  it('bounds searches', () => {
    const schema = toolsFor(true).byName.get('search_sops')!.schema
    expect(schema.safeParse({ query: 'refund window' }).success).toBe(true)
    expect(schema.safeParse({ query: '' }).success).toBe(false)
    expect(schema.safeParse({ query: 'refund', limit: 50 }).success).toBe(false)
  })

  it('searches kept conversations for everyone who can ask, within bounds', () => {
    expect(toolsFor(false).byName.has('search_conversations')).toBe(true)
    const schema = toolsFor(false).byName.get('search_conversations')!.schema
    expect(schema.safeParse({ query: 'who agreed to replacements' }).success).toBe(true)
    expect(schema.safeParse({ query: ' ' }).success).toBe(false)
    expect(schema.safeParse({ query: 'refund', limit: 11 }).success).toBe(false)
  })
})

describe('systemPrompt', () => {
  const base = {
    orgName: 'Acme Co.', today: '2026-12-09', timeZone: 'America/Chicago', canEdit: true,
    person: { name: 'Alex Morgan', title: 'Operations Director', team: 'Operations', role: 'owner' },
    documents: [
      { id: 'd2', number: 'SUP-001', title: 'Customer Refund Policy', status: 'published', department: 'Support', owner: 'Maria', nextReview: '2027-06-01' },
      { id: 'd1', number: 'FIN-001', title: 'Expense Reimbursement', status: 'published', department: 'Finance', owner: null, nextReview: null },
    ],
  }

  it('keeps the instructions separate from the workspace snapshot (so they cache)', () => {
    const [instructions, snapshot] = systemPrompt(base)
    expect(instructions!.text).not.toContain('Acme')
    expect(snapshot!.text).toContain('Today is 2026-12-09 (America/Chicago)')
    expect(snapshot!.text.indexOf('FIN-001')).toBeLessThan(snapshot!.text.indexOf('SUP-001'))
    expect(snapshot!.text).toContain('next review 2027-06-01')
  })

  it('tells the assistant when the person is a viewer', () => {
    expect(systemPrompt({ ...base, canEdit: false })[1]!.text).toContain('is a viewer')
    expect(systemPrompt(base)[1]!.text).not.toContain('is a viewer')
  })
})

describe('who the assistant can name', () => {
  it('names people who left as former members, and someone who came back as the member they are now', () => {
    const members = new Map([['back', { name: 'Rae Moss', role: 'approver', team: 'Legal', title: 'Counsel' }]])
    const roster = rosterOf(members, [{ user_id: 'gone', name: 'Michael Osei' }, { user_id: 'back', name: 'Rae Old' }])
    expect(roster.get('gone')).toEqual({ name: 'Michael Osei (former member)', role: 'former member', team: '', title: '' })
    expect(roster.get('back')).toEqual({ name: 'Rae Moss', role: 'approver', team: 'Legal', title: 'Counsel' })
    expect(roster.size).toBe(2)
  })
})
