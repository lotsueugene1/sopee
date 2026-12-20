import { describe, expect, it } from 'vitest'
import { approvalTally, approvalTurn, handOnNote, waitingOnPerson } from '../../app/utils/approval-turn'
import type { Approver, Revision } from '#shared/types/sopee'

const person = (id: string, name = id) => ({ id, name, initials: name.slice(0, 2).toUpperCase() })
const approver = (id: string, action: Approver['action'], stage = 1, mode: Approver['mode'] = 'all'): Approver => ({ person: person(id), action, stage, mode })
const change = (ref: string, status: Revision['status'], approvers: Approver[], proposedBy: string | null = null) =>
  ({ ref, status, approvers, proposedBy: proposedBy ? person(proposedBy) : null, selfApproval: false }) as Pick<Revision, 'ref' | 'status' | 'approvers' | 'proposedBy' | 'selfApproval'>

describe('approvalTurn', () => {
  it('waits on the earliest step with someone still to approve', () => {
    const r = change('REV-1', 'pending', [approver('tom', 'approved'), approver('ana', 'pending', 2), approver('bo', 'pending', 2), approver('cy', 'pending', 3)])
    expect(approvalTurn(r, 'ana')).toEqual({ stage: 2, waitingOn: ['ana', 'bo'], mine: true })
    expect(approvalTurn(r, 'cy').mine).toBe(false)
  })
  it('is never the turn of whoever proposed it, unless the rules allow approving your own change', () => {
    const r = change('REV-1', 'pending', [approver('ana', 'pending')], 'ana')
    expect(approvalTurn(r, 'ana').mine).toBe(false)
    expect(approvalTurn({ ...r, selfApproval: true }, 'ana').mine).toBe(true)
  })
})

describe('waitingOnPerson', () => {
  const changes = [
    change('REV-1', 'pending', [approver('ana', 'pending')]),
    change('REV-2', 'changes_requested', [approver('ana', 'pending', 2), approver('bo', 'changes_requested')]),
    change('REV-3', 'pending', [approver('ana', 'approved'), approver('bo', 'pending', 2)]),
    change('REV-4', 'published', [approver('ana', 'approved')]),
    change('REV-5', 'pending', [approver('ana', 'skipped'), approver('bo', 'pending')]),
  ]
  it('lists the open changes still waiting on them at any step', () => {
    expect(waitingOnPerson(changes, 'ana').map((r) => r.ref)).toEqual(['REV-1', 'REV-2'])
  })
  it('leaves out a request for changes they made: it stands until the draft is edited', () => {
    expect(waitingOnPerson(changes, 'bo').map((r) => r.ref)).toEqual(['REV-3', 'REV-5'])
  })
  it('is nothing without a person', () => {
    expect(waitingOnPerson(changes, undefined)).toEqual([])
  })
})

describe('handOnNote', () => {
  it('names one change, or several, and what happens to them', () => {
    expect(handOnNote(['REV-1'], 'their')).toBe('REV-1 is waiting on their approval. The other approvers on that step can still approve it; if there are none, any owner or admin can.')
    expect(handOnNote(['REV-1', 'REV-2'], 'your')).toBe('REV-1 and REV-2 are waiting on your approval. The other approvers on those steps can still approve them; where there are none, any owner or admin can.')
  })
  it('names the first three of a long list and counts the rest', () => {
    expect(handOnNote(['REV-1', 'REV-2', 'REV-3', 'REV-4'], 'their')).toMatch(/^REV-1, REV-2, REV-3, and REV-4 are waiting/)
    expect(handOnNote(['REV-1', 'REV-2', 'REV-3', 'REV-4', 'REV-5'], 'their')).toMatch(/^REV-1, REV-2, REV-3, and 2 more are waiting/)
  })
  it('says nothing when nothing waits on them', () => {
    expect(handOnNote([], 'their')).toBe('')
  })
})

describe('approvalTally', () => {
  it('needs one approval from an “any one of” step, and one from everyone on an “all of” step', () => {
    const approvers = [approver('ana', 'approved', 1), approver('bo', 'pending', 1), approver('cy', 'pending', 2, 'any'), approver('di', 'pending', 2, 'any')]
    expect(approvalTally(approvers)).toEqual({ done: 1, needed: 3 })
  })
  it('counts an “any one of” step once it is approved, whoever was skipped', () => {
    expect(approvalTally([approver('cy', 'approved', 1, 'any'), approver('di', 'skipped', 1, 'any')])).toEqual({ done: 1, needed: 1 })
  })
  it('leaves out someone taken off a step, and a step nobody is left on', () => {
    // Michael left: his step is skipped, and any one admin approves in a step of its own
    const approvers = [approver('michael', 'skipped', 1), approver('linda', 'pending', 2, 'any'), approver('james', 'pending', 2, 'any'), approver('owner', 'pending', 2, 'any')]
    expect(approvalTally(approvers)).toEqual({ done: 0, needed: 1 })
    expect(approvalTally([approver('aisha', 'skipped', 1), approver('tom', 'pending', 1)])).toEqual({ done: 0, needed: 1 })
  })
  it('still needs someone who asked for changes', () => {
    expect(approvalTally([approver('ana', 'changes_requested'), approver('bo', 'approved')])).toEqual({ done: 1, needed: 2 })
  })
})
