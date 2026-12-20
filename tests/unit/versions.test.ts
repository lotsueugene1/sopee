import { describe, expect, it } from 'vitest'
import type { DocVersion } from '#shared/types/sopee'
import { isCalendarDay } from '../../shared/utils/calendar-day'
import { calendarDay, labelDay, todayIn } from '../../app/utils/format'
import { effectiveNote, versionInForce } from '../../app/utils/versions'
import { buildWorkspace, type RawWorkspace } from '../../app/utils/workspace-map'

const now = Date.parse('2026-12-09T15:00:00Z')
const fmt = (d: string) => calendarDay(d, now)

describe('calendar days', () => {
  it('formats a day without shifting it, adding the year only for other years', () => {
    expect(calendarDay('2026-12-01', now)).toBe('Dec 1')
    expect(calendarDay('2027-01-01', now)).toBe('Jan 1, 2027')
    // a zone west of UTC must not turn Dec 1 into Nov 30
    expect(calendarDay('2026-12-01', now, 'America/Los_Angeles')).toBe('Dec 1')
  })

  it('knows today in a zone', () => {
    expect(todayIn(Date.parse('2026-12-09T03:00:00Z'), 'UTC')).toBe('2026-12-09')
    expect(todayIn(Date.parse('2026-12-09T03:00:00Z'), 'America/Chicago')).toBe('2026-12-08')
  })

  it('reads the day out of a version label, suffix or not', () => {
    expect(labelDay('2026-12-09')).toBe('2026-12-09')
    expect(labelDay('2026-12-09.2')).toBe('2026-12-09')
  })

  it('accepts only real days', () => {
    expect(isCalendarDay('2027-01-01')).toBe(true)
    expect(isCalendarDay('2028-02-29')).toBe(true)
    expect(isCalendarDay('2026-02-31')).toBe(false)
    expect(isCalendarDay('2026-2-1')).toBe(false)
    expect(isCalendarDay('next tuesday')).toBe(false)
  })
})

const v = (label: string, effectiveOn: string, version: number): DocVersion =>
  ({ version, label, effectiveOn, summary: '', revisionId: null, createdAt: `${label.slice(0, 10)}T12:00:00Z`, createdBy: null })

describe('version in force', () => {
  it('is the latest version once its effective day has come', () => {
    const versions = [v('2026-12-01', '2026-12-01', 2), v('2026-11-12', '2026-11-12', 1)]
    expect(versionInForce(versions, '2026-12-09')?.label).toBe('2026-12-01')
  })

  it('stays on the previous version until a future effective day', () => {
    const versions = [v('2026-12-09', '2027-01-01', 3), v('2026-12-01', '2026-12-01', 2)]
    expect(versionInForce(versions, '2026-12-09')?.label).toBe('2026-12-01')
    expect(versionInForce(versions, '2027-01-01')?.label).toBe('2026-12-09')
  })

  it('is nothing when no version has taken effect yet', () => {
    expect(versionInForce([v('2026-12-09', '2027-01-01', 1)], '2026-12-09')).toBeUndefined()
  })
})

describe('effective note', () => {
  it('says nothing when a change takes effect the day it is published', () => {
    expect(effectiveNote('2026-12-09', '2026-12-09', '2026-12-09', fmt)).toBeNull()
    expect(effectiveNote(null, '2026-12-09', '2026-12-09', fmt)).toBeNull()
  })

  it('looks ahead for future days and back for past ones', () => {
    expect(effectiveNote('2027-01-01', null, '2026-12-09', fmt)).toBe('Takes effect Jan 1, 2027')
    expect(effectiveNote('2026-12-01', '2026-12-09', '2026-12-09', fmt)).toBe('Effective Dec 1')
  })
})

describe('workspace mapping', () => {
  const docId = '00000000-0000-0000-0000-00000000000d'
  const revId = '00000000-0000-0000-0000-00000000000r'
  const raw = {
    org: { id: 'o', name: 'Acme', draft_threshold: 0.7, time_zone: 'UTC' },
    members: [],
    conversations: [],
    decisions: [],
    revisions: [{ id: revId, ref: 'REV-1', title: 'Policy', decision_id: null, document_id: docId, section_id: 's', base_version: 1, before: '', after: '', rationale: '', status: 'published', created_at: '2026-12-09T12:00:00Z', published_at: '2026-12-09T13:00:00Z', published_version: 2, workflow_id: null, proposed_by: null, change_type: 'policy', effective_on: '2027-01-01', self_approval: false, approval: [] }],
    documents: [{
      id: docId, title: 'Refunds', team: '', platform: 'sopee', sync_mode: 'hosted', sync_status: 'ok', external_url: null, owner_user_id: null, current_version: 2, updated_at: '2026-12-09T13:00:00Z',
      document_section: [],
      document_version: [
        { version: 1, label: '2026-11-12', effective_on: '2026-11-12', summary: 'Imported', revision_id: null, created_at: '2026-11-12T10:00:00Z', created_by: null },
        { version: 2, label: '2026-12-09', effective_on: '2027-01-01', summary: 'Policy', revision_id: revId, created_at: '2026-12-09T13:00:00Z', created_by: null },
      ],
    }],
    workflows: [],
    audit: [
      { id: 1, org_id: 'o', at: '2026-12-09T13:00:00Z', actor_user_id: null, actor_label: 'Sopee', action: 'revision.published', target_type: 'document', target_id: docId, target_label: 'Refunds', detail: { version: 2, revision: 'REV-1' } },
      { id: 2, org_id: 'o', at: '2026-12-09T13:00:00Z', actor_user_id: null, actor_label: 'Sopee', action: 'revision.published', target_type: 'document', target_id: docId, target_label: 'Refunds', detail: { version: 9 } },
    ],
    integrations: [], channels: [], invitations: [], meetings: [],
  } as unknown as RawWorkspace

  const ws = buildWorkspace(raw)

  it('names the current version by its label and carries when it takes effect', () => {
    const doc = ws.documents[0]!
    expect(doc.versionLabel).toBe('2026-12-09')
    expect(doc.effectiveOn).toBe('2027-01-01')
    expect(doc.versions?.map((x) => x.label)).toEqual(['2026-12-09', '2026-11-12'])
    expect(doc.versions?.[0]?.changeType).toBe('policy')
    expect(ws.revisions[0]?.effectiveOn).toBe('2027-01-01')
  })

  it('shows the label in the audit log for publishes that recorded only the internal number', () => {
    expect(ws.auditEvents[0]?.detail).toBe('Version 2026-12-09 · REV-1')
    expect(ws.auditEvents[1]?.detail).toBe('New version')
  })
})

describe('records of people who left', () => {
  const revId = '00000000-0000-0000-0000-0000000000b1'
  const approval = (id: string, user: string, action: string) => ({
    id, org_id: 'o', revision_id: revId, stage: 1, stage_label: 'Review', mode: 'all', approver_user_id: user, action,
    acted_at: action === 'pending' ? null : '2026-12-09T12:00:00Z', acted_by: action === 'pending' ? null : user, note: null, signed_name: null, meaning: null,
  })
  const event = (id: number, actor: string, label: string) => ({
    id, org_id: 'o', at: '2026-12-10T09:00:00Z', actor_user_id: actor, actor_label: label, action: 'revision.proposed', target_type: 'revision', target_id: 'REV-3', target_label: 'REV-3', detail: {},
  })
  const raw = {
    org: { id: 'o', name: 'Acme', draft_threshold: 0.7, time_zone: 'UTC' },
    members: [{ org_id: 'o', user_id: 'back', role: 'approver', display_name: 'Rae Moss', email: 'rae@example.com', title: 'Analyst', team: '', joined_at: '2026-12-01T00:00:00Z' }],
    // Rae left once and came back: the member she is now wins over the name she left with
    formerMembers: [{ user_id: 'gone', name: 'Michael Osei' }, { user_id: 'back', name: 'Rae Old' }],
    conversations: [], decisions: [], documents: [], workflows: [],
    revisions: [{
      id: revId, ref: 'REV-3', title: 'Policy', decision_id: null, document_id: 'd', section_id: 's', base_version: 1, before: '', after: '', rationale: '', status: 'changes_requested',
      created_at: '2026-12-09T12:00:00Z', published_at: null, published_version: null, workflow_id: null, proposed_by: 'gone', change_type: 'policy', effective_on: null, self_approval: false,
      approval: [approval('b1', 'gone', 'changes_requested'), approval('b2', 'back', 'pending'), approval('b3', 'before-names-were-kept', 'skipped')],
    }],
    // The log keeps the name from someone's session at the time; the name the workspace knew them by comes first
    audit: [event(5, 'gone', 'Mike Osei'), event(6, 'before-names-were-kept', 'Priya Nair')],
    integrations: [], channels: [], invitations: [], meetings: [],
  } as unknown as RawWorkspace
  const ws = buildWorkspace(raw)

  it('names someone who left, and says they left', () => {
    const rev = ws.revisions[0]!
    expect(rev.proposedBy).toMatchObject({ name: 'Michael Osei', role: 'Former member' })
    expect(rev.approvers.map((a) => [a.person.name, a.person.role])).toEqual([
      ['Former member', ''],
      ['Michael Osei', 'Former member'],
      ['Rae Moss', 'Analyst'],
    ])
  })

  it('names who acted in the audit log as the workspace knew them, else as the log recorded them', () => {
    const actors = ws.auditEvents.map((e) => (e.actor === 'sopee' ? e.actor : e.actor.name))
    expect(actors).toEqual(['Michael Osei', 'Priya Nair'])
  })
})
