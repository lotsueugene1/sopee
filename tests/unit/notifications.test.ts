import { describe, expect, it } from 'vitest'
import { NOTIFICATION_KINDS, REMINDER_DAYS, bellLabel, notificationText, reminderEvery, unreadBadge, type NotificationLike } from '../../shared/notifications'

const base: NotificationLike = { kind: 'approval', event: '', ref: 'REV-4012', title: 'Check refunds weekly', actorLabel: 'Michael Osei', detail: {} }
const say = (n: Partial<NotificationLike>) => notificationText({ ...base, ...n }, (d) => `[${d}]`)

describe('what each notification says', () => {
  it('names the change, the step and who sent it on an approval', () => {
    expect(say({ detail: { step: 'SOP owner' } })).toEqual({ line: '“Check refunds weekly” is waiting for your approval', more: 'REV-4012 · SOP owner · from Michael Osei' })
  })
  it('gives the approver’s note when changes are asked for, else the change', () => {
    expect(say({ kind: 'changes_requested', detail: { note: 'Say who covers holidays' } })).toEqual({ line: 'Michael Osei asked for changes to “Check refunds weekly”', more: '“Say who covers holidays”' })
    expect(say({ kind: 'changes_requested' }).more).toBe('REV-4012')
  })
  it('says how a change was decided', () => {
    expect(say({ kind: 'outcome', event: 'published' })).toEqual({ line: '“Check refunds weekly” was published', more: 'REV-4012 · approved by Michael Osei' })
    expect(say({ kind: 'outcome', event: 'rejected', detail: { note: 'One approver' } })).toEqual({ line: 'Michael Osei rejected “Check refunds weekly”', more: '“One approver”' })
    expect(say({ kind: 'outcome', event: 'stale' })).toEqual({ line: '“Check refunds weekly” is out of date, so it can’t be published', more: 'REV-4012' })
  })
  it('says why a decision needs confirming', () => {
    expect(say({ kind: 'decision', ref: 'DEC-7', title: 'Refunds over $500 need two approvers', detail: { maker: 'Michael Osei' } })).toEqual({
      line: 'DEC-7 needs confirming: Refunds over $500 need two approvers',
      more: 'Michael Osei isn’t allowed to make it under the decision authority rules.',
    })
  })
  it('asks for the read confirmation and gives the review date the reader’s way', () => {
    expect(say({ kind: 'acknowledge', ref: 'SOP-003' }).line).toBe('“Check refunds weekly” has a new version for you to read')
    expect(say({ kind: 'review_due', ref: 'SOP-003', detail: { due: '2027-01-12' } }).line).toBe('“Check refunds weekly” is due for review on [2027-01-12]')
    expect(say({ kind: 'review_due', event: 'overdue', ref: 'SOP-003', detail: { due: '2026-12-01' } }).line).toBe('“Check refunds weekly” was due for review on [2026-12-01]')
    expect(say({ kind: 'review_due', ref: 'SOP-003' })).toEqual({ line: '“Check refunds weekly” is due for review', more: 'SOP-003 · You own it' })
  })
  it('names someone when the person isn’t known', () => {
    expect(say({ kind: 'changes_requested', actorLabel: '' }).line).toBe('Someone asked for changes to “Check refunds weekly”')
  })
  it('has a label and a line for every kind the database writes', () => {
    expect(NOTIFICATION_KINDS.map((k) => k.kind)).toEqual(['approval', 'changes_requested', 'outcome', 'decision', 'acknowledge', 'review_due', 'training'])
    for (const k of NOTIFICATION_KINDS) expect(say({ kind: k.kind }).line).toBeTruthy()
  })
})

describe('what a training notification says', () => {
  const t = (n: Partial<NotificationLike>) => say({ kind: 'training', ref: '', title: 'New hire essentials', ...n })
  it('says it is assigned, when it is due and whether it is required', () => {
    expect(t({ event: 'assigned', detail: { due: '2030-01-10' } })).toEqual({ line: '“New hire essentials” is assigned to you', more: 'Due [2030-01-10] · Required' })
    expect(t({ event: 'assigned', detail: { optional: true } })).toEqual({ line: '“New hire essentials” is assigned to you', more: 'No due date · Optional' })
  })
  it('says how far they have got as it comes due or is overdue', () => {
    expect(t({ event: 'due', detail: { due: '2030-01-10', done: 1, total: 3 } })).toEqual({ line: '“New hire essentials” is due on [2030-01-10]', more: '1 of 3 documents done' })
    expect(t({ event: 'overdue', detail: { due: '2030-01-10', done: 0, total: 3, reminder: true } }).line).toBe('Reminder: “New hire essentials” was due on [2030-01-10]')
  })
  it('names who reminded them, with their note', () => {
    expect(t({ event: 'nudge', actorLabel: 'Linda Park', detail: { note: 'Please finish by Friday' } })).toEqual({ line: 'Linda Park reminded you to finish “New hire essentials”', more: '“Please finish by Friday”' })
    expect(t({ event: 'nudge', actorLabel: 'Linda Park', detail: {} }).more).toBe('Find it under Training')
  })
})

describe('what a reminder says', () => {
  it('is the notification with “Reminder” in front of its line', () => {
    expect(say({ detail: { step: 'Step 1', reminder: true } })).toEqual({
      line: 'Reminder: “Check refunds weekly” is waiting for your approval', more: 'REV-4012 · Step 1 · from Michael Osei',
    })
    expect(say({ kind: 'review_due', event: 'overdue', ref: 'SUP-001', detail: { due: '2026-12-14', reminder: true } }))
      .toEqual({ line: 'Reminder: “Check refunds weekly” was due for review on [2026-12-14]', more: 'SUP-001 · You own it' })
  })
  it('offers every day, 2 days, 3 days, a week or never, as the setting reads', () => {
    expect(REMINDER_DAYS.map(reminderEvery)).toEqual(['every day', 'every 2 days', 'every 3 days', 'every week', 'never'])
  })
})

describe('the bell', () => {
  it('shows nothing at 0 and 9+ above nine', () => {
    expect([0, 1, 9, 10, 250].map(unreadBadge)).toEqual(['', '1', '9', '9+', '9+'])
  })
  it('says the count in words', () => {
    expect(bellLabel(0)).toBe('Notifications, none unread')
    expect(bellLabel(12)).toBe('Notifications, 12 unread')
  })
})
