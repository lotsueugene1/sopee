import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { changeSources, heldBecause, impactFrom, needsConfirmation, notReadyReason, readyToDraft, sourceMessages } from '#shared/decisions'
import { slackChange, slackConversationKey, slackMentions, slackText, slackTime, threadTitle } from '#shared/slack'
import type { ChangeSet, Member, Revision, SopDocument } from '#shared/types/sopee'
import { verifySlackRequest } from '~~/server/services/conversations/slack'
import { rolloutFor } from '~~/app/utils/rollout'

describe('decisions that need someone to settle them', () => {
  const d = (over: Partial<Parameters<typeof needsConfirmation>[0]> = {}) => ({ kind: 'decision' as const, authority: 'unauthorized' as const, confirmedAt: null, status: 'detected', ...over })

  it('asks for confirmation when the rules didn’t allow it, or couldn’t tell who it was', () => {
    expect(needsConfirmation(d())).toBe(true)
    expect(needsConfirmation(d({ authority: 'unclear' }))).toBe(true)
  })
  it('doesn’t once it is confirmed, allowed, drafted, dismissed, or only a proposal', () => {
    expect(needsConfirmation(d({ confirmedAt: '2026-12-09T10:00:00Z' }))).toBe(false)
    expect(needsConfirmation(d({ authority: 'authorized' }))).toBe(false)
    expect(needsConfirmation(d({ status: 'drafted' }))).toBe(false)
    expect(needsConfirmation(d({ status: 'dismissed' }))).toBe(false)
    expect(needsConfirmation(d({ kind: 'proposal' }))).toBe(false)
  })
  it('drafts only from decisions that stand', () => {
    expect(readyToDraft({ kind: 'decision', authority: 'authorized', confirmedAt: null })).toBe(true)
    expect(readyToDraft({ kind: 'decision', authority: 'unchecked', confirmedAt: null })).toBe(true)
    expect(readyToDraft({ kind: 'decision', authority: 'unauthorized', confirmedAt: null })).toBe(false)
    expect(readyToDraft({ kind: 'decision', authority: 'unauthorized', confirmedAt: '2026-12-09T10:00:00Z' })).toBe(true)
    expect(readyToDraft({ kind: 'proposal', authority: 'authorized', confirmedAt: null })).toBe(false)
    expect(readyToDraft({ kind: 'suggestion', authority: 'unchecked', confirmedAt: null })).toBe(false)
  })
  it('says why a decision is held: not allowed, or nobody to check', () => {
    expect(heldBecause('unauthorized')).toBe('The person who made it isn’t allowed to.')
    expect(heldBecause('unclear')).toBe('Sopee couldn’t tell who made it, so it can’t check their authority.')
  })
  it('refuses drafting with the reason that fits', () => {
    const base = { ref: 'DEC-1', kind: 'decision' as const, confirmedAt: null }
    expect(notReadyReason({ ...base, authority: 'unauthorized' })).toBe('DEC-1 needs confirming first. The person who made it isn’t allowed to.')
    expect(notReadyReason({ ...base, authority: 'unclear' })).toBe('DEC-1 needs confirming first. Sopee couldn’t tell who made it, so it can’t check their authority.')
    expect(notReadyReason({ ...base, authority: 'unclear', confirmedAt: '2026-12-09T10:00:00Z' })).toBeNull()
    expect(notReadyReason({ ...base, authority: 'authorized' })).toBeNull()
    expect(notReadyReason({ ...base, kind: 'proposal', authority: 'authorized' })).toBe('DEC-1 is a proposal, not a decision yet. Nothing changes until someone decides it.')
  })
  it('a change rests on the messages its analysis named, or on all of the decision’s, the deciding one among them', () => {
    const section = { sectionId: 's1', documentId: 'd', documentNumber: 'SUP-001', documentTitle: 'Refunds', number: '1', heading: 'h', reason: 'r', change: 'c', confidence: 0.9 }
    const d = { evidenceMessageIds: ['m1', 'm2'], decidedMessageId: 'm3', impact: { analyzedAt: '', note: '', searched: 2, sections: [{ ...section, messageIds: ['m2'] }, { ...section, sectionId: 's2', messageIds: [] }] } }
    expect(changeSources(d, 's1')).toEqual(['m2'])
    expect(changeSources(d, 's2')).toEqual(['m1', 'm2', 'm3'])
    expect(changeSources({ ...d, impact: null }, 's1')).toEqual(['m1', 'm2', 'm3'])
  })
  it('lists a decision’s source messages in the order they were said, once each', () => {
    const said = ['m0', 'm1', 'm2', 'm3'].map((id) => ({ id }))
    expect(sourceMessages({ evidenceMessageIds: ['m3', 'm1'], decidedMessageId: 'm1' }, said).map((m) => m.id)).toEqual(['m1', 'm3'])
  })
  it('reads a stored impact analysis, and nothing else; one from before changes named their messages names none', () => {
    const impact = { analyzedAt: '2026-12-09T10:00:00Z', searched: 12, note: '', sections: [{ sectionId: 's', documentId: 'd', documentNumber: 'SUP-001', documentTitle: 'Refunds', number: '3.2', heading: 'Eligibility', reason: 'r', change: 'c', confidence: 0.9 }] }
    expect(impactFrom(impact)?.sections[0]?.documentNumber).toBe('SUP-001')
    expect(impactFrom(impact)?.sections[0]?.messageIds).toEqual([])
    expect(impactFrom(null)).toBeNull()
    expect(impactFrom({ sections: 'nope' })).toBeNull()
  })
})

describe('Slack messages', () => {
  it('reads people talking, and skips bots and channel housekeeping', () => {
    expect(slackChange({ type: 'message', channel: 'C1', user: 'U1', text: 'Hi', ts: '1.000100' })).toMatchObject({ kind: 'said', thread: null })
    expect(slackChange({ type: 'message', channel: 'C1', user: 'U1', text: 'Reply', ts: '2.0', thread_ts: '1.000100' })).toMatchObject({ kind: 'said', thread: '1.000100' })
    // A thread's first message has thread_ts equal to its own ts: it was posted to the channel
    expect(slackChange({ type: 'message', channel: 'C1', user: 'U1', text: 'Start', ts: '1.0', thread_ts: '1.0' })).toMatchObject({ kind: 'said', thread: null })
    expect(slackChange({ type: 'message', channel: 'C1', bot_id: 'B1', text: 'Deployed', ts: '3.0' }).kind).toBe('ignored')
    expect(slackChange({ type: 'message', subtype: 'channel_join', channel: 'C1', user: 'U1', ts: '3.0' }).kind).toBe('ignored')
  })
  it('follows edits and deletes', () => {
    expect(slackChange({ type: 'message', subtype: 'message_changed', channel: 'C1', ts: '9.0', message: { user: 'U1', text: 'Fixed', ts: '1.0' } })).toMatchObject({ kind: 'edited', ts: '1.0', text: 'Fixed' })
    expect(slackChange({ type: 'message', subtype: 'message_deleted', channel: 'C1', ts: '9.0', deleted_ts: '1.0' })).toMatchObject({ kind: 'deleted', ts: '1.0' })
  })
  it('turns Slack markup into plain text', () => {
    expect(slackText('<@U1> and <@U2|sam>: see <https://acme.com/refunds|the policy> in <#C9|support> &amp; tell <!here>', { U1: 'Sarah Kim' }))
      .toBe('@Sarah Kim and @sam: see the policy (https://acme.com/refunds) in #support & tell @here')
    expect(slackText('<https://acme.com>')).toBe('https://acme.com')
    expect(slackMentions('<@U1> <@U2|x> <@U1>')).toEqual(['U1', 'U2'])
  })
  it('keeps a thread as one conversation and channel messages by day in the workspace’s zone', () => {
    // 2026-12-10 03:00 UTC is still December 9 in Chicago
    const ts = String(Date.UTC(2026, 11, 10, 3) / 1000)
    expect(slackConversationKey('C1', ts, null, 'America/Chicago')).toBe('C1:d:2026-12-09')
    expect(slackConversationKey('C1', ts, null, 'UTC')).toBe('C1:d:2026-12-10')
    expect(slackConversationKey('C1', ts, '1.5', 'UTC')).toBe('C1:t:1.5')
    expect(slackTime('1796842989.788631').toISOString()).toBe('2026-12-09T19:03:09.789Z')
  })
  it('titles a thread from its first line', () => {
    expect(threadTitle('Refund window\nmore', 'ops')).toBe('Refund window')
    expect(threadTitle('', 'ops')).toBe('Thread in #ops')
    expect(threadTitle('x'.repeat(100), 'ops')).toHaveLength(78)
  })
  it('accepts only requests signed with the signing secret, within five minutes', () => {
    const secret = 'shh'
    const now = Date.UTC(2026, 11, 9, 12)
    const ts = String(now / 1000)
    const body = '{"type":"event_callback"}'
    const sig = `v0=${createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')}`
    expect(verifySlackRequest(secret, ts, sig, body, now)).toBe(true)
    expect(verifySlackRequest(secret, ts, sig, `${body} `, now)).toBe(false)
    expect(verifySlackRequest('other', ts, sig, body, now)).toBe(false)
    expect(verifySlackRequest(secret, ts, sig, body, now + 6 * 60_000)).toBe(false)
    expect(verifySlackRequest(secret, undefined, sig, body, now)).toBe(false)
    expect(verifySlackRequest('', ts, sig, body, now)).toBe(false)
  })
})

describe('rollout', () => {
  const member = (id: string, team: string): Member => ({ id, name: id.toUpperCase(), initials: id.slice(0, 2).toUpperCase(), email: `${id}@x.com`, access: 'approver', team, joinedAt: '2026-01-01' })
  const members = [member('ann', 'Support'), member('bob', 'Support'), member('cat', 'Operations')]
  const doc = (id: string, number: string, over: Partial<SopDocument> = {}): SopDocument => ({
    id, number, title: number, docType: 'sop', status: 'published', department: null, reviewIntervalMonths: 12, nextReviewOn: null, requiresAcknowledgment: false,
    archived: null, reviews: [], acknowledgments: [], openDraft: null, owner: { id: 'o', name: 'O', initials: 'O' }, platform: 'sopee', version: 2,
    sections: [], updatedAt: '', pendingRevisions: 0, tags: [], versions: [], ...over,
  } as SopDocument)
  const rev = (id: string, documentId: string, status: Revision['status'], over: Partial<Revision> = {}): Revision => ({
    id, ref: id, title: 't', decisionId: 'dec', documentId, kind: 'section', sectionId: `${id}-s`, baseVersion: 1, before: '', after: '', summary: '', status, approvers: [], createdAt: '2026-12-09T10:00:00Z', ...over,
  })
  const set: ChangeSet = { id: 'cs', ref: 'CR-101', title: 't', rationale: '', decisionId: 'dec', effectiveOn: '2027-01-05', status: 'open', createdBy: null, createdAt: '', closedAt: null, revisionIds: ['r1', 'r2'] }

  it('hasn’t started until something is sent for approval', () => {
    expect(rolloutFor({ id: 'dec' }, { revisions: [], documents: [], members, changeSets: [] }, '2026-12-09').stage).toBe('none')
  })
  it('is in review while any change is', () => {
    const r = rolloutFor({ id: 'dec' }, { revisions: [rev('r1', 'd1', 'approved'), rev('r2', 'd2', 'pending')], documents: [doc('d1', 'SUP-001'), doc('d2', 'OPS-001')], members, changeSets: [set] }, '2026-12-09')
    expect(r).toMatchObject({ stage: 'in_review', documents: 2, published: 0 })
    expect(r.changeSet?.ref).toBe('CR-101')
  })
  it('is scheduled once published with a later effective date, and counts confirmations by team', () => {
    const v = (revisionId: string) => [{ version: 3, label: '2026-12-09', effectiveOn: '2027-01-05', summary: '', revisionId, createdAt: '', createdBy: null }]
    const d1 = doc('d1', 'SUP-001', { requiresAcknowledgment: true, versions: v('r1'), acknowledgments: [{ version: 3, userId: 'ann', signedName: 'Ann', at: '' }, { version: 2, userId: 'bob', signedName: 'Bob', at: '' }] })
    const d2 = doc('d2', 'OPS-001', { versions: v('r2') })
    const r = rolloutFor({ id: 'dec' }, { revisions: [rev('r1', 'd1', 'published'), rev('r2', 'd2', 'published')], documents: [d1, d2], members, changeSets: [{ ...set, status: 'published' }] }, '2026-12-09')
    expect(r).toMatchObject({ stage: 'scheduled', published: 2, effectiveOn: '2027-01-05', acknowledged: 1, audience: 3 })
    const support = r.teams.find((t) => t.team === 'Support')!
    // Bob confirmed an older version, which doesn't count
    expect(support).toMatchObject({ acknowledged: 1, total: 2 })
    expect(support.waiting.map((m) => m.id)).toEqual(['bob'])
    expect(rolloutFor({ id: 'dec' }, { revisions: [rev('r1', 'd1', 'published'), rev('r2', 'd2', 'published')], documents: [d1, d2], members, changeSets: [] }, '2027-01-06').stage).toBe('in_force')
  })
  it('counts a redrafted section once, by its latest change', () => {
    const r = rolloutFor({ id: 'dec' }, { revisions: [rev('r1', 'd1', 'rejected', { sectionId: 's' }), rev('r3', 'd1', 'pending', { sectionId: 's', createdAt: '2026-12-10T10:00:00Z' })], documents: [doc('d1', 'SUP-001')], members, changeSets: [] }, '2026-12-09')
    expect(r.changes.map((c) => c.revision.id)).toEqual(['r3'])
    expect(r.stage).toBe('in_review')
  })
})
