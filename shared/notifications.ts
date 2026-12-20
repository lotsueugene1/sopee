/*
 * Notifications: what each kind is called and what it says, in one place. Each goes to the person
 * who has to act, never to whoever caused it, and the database writes them as the work happens.
 */

export type NotificationKind = 'approval' | 'changes_requested' | 'outcome' | 'decision' | 'acknowledge' | 'review_due' | 'training'

/** Each kind with when it comes, and (`reason`) why someone gets it, for the foot of its email */
export const NOTIFICATION_KINDS: { kind: NotificationKind; label: string; hint: string; reason: string }[] = [
  { kind: 'approval', label: 'Waiting for your approval', hint: 'When it’s your turn to approve a change', reason: 'it’s your turn to approve this change' },
  { kind: 'changes_requested', label: 'Changes requested', hint: 'When an approver asks for changes to yours', reason: 'you proposed this change' },
  { kind: 'outcome', label: 'Your change is decided', hint: 'When it’s published or rejected, or can no longer be published', reason: 'you proposed this change' },
  { kind: 'decision', label: 'A decision needs confirming', hint: 'When Sopee finds one you can confirm', reason: 'the decision authority rules let you confirm it' },
  { kind: 'acknowledge', label: 'A new version to read', hint: 'When a document you must confirm reading changes', reason: 'everyone confirms they’ve read this document' },
  { kind: 'review_due', label: 'A document you own is due for review', hint: '30 days before its review date', reason: 'you own this document' },
  { kind: 'training', label: 'Training assigned to you', hint: 'When it’s assigned, as it comes due, and when someone reminds you', reason: 'this training is assigned to you' },
]
export const isNotificationKind = (k: string): k is NotificationKind => NOTIFICATION_KINDS.some((n) => n.kind === k)

export interface NotificationLike {
  kind: NotificationKind
  event: string
  ref: string
  title: string
  actorLabel: string
  /**
   * `reminder`: told again because it's still waiting. Training: `optional` when it isn't required, and
   * `done` of `total` documents when it comes due.
   */
  detail: { note?: string; step?: string; maker?: string; due?: string; reminder?: boolean; optional?: boolean; done?: number; total?: number }
}

/**
 * What a notification says: one line, and what to know besides (who, the note, the date). `day`
 * writes a calendar day the way the reader sees dates ("Jan 12").
 */
export function notificationText(n: NotificationLike, day: (iso: string) => string = (d) => d): { line: string; more: string } {
  const said = whatItSays(n, day)
  // A reminder is the notification told again, with "Reminder" in its words
  return n.detail.reminder ? { ...said, line: `Reminder: ${said.line}` } : said
}

function whatItSays(n: NotificationLike, day: (iso: string) => string): { line: string; more: string } {
  const title = `“${n.title}”`
  const who = n.actorLabel || 'Someone'
  switch (n.kind) {
    case 'approval':
      return { line: `${title} is waiting for your approval`, more: [n.ref, n.detail.step, `from ${who}`].filter(Boolean).join(' · ') }
    case 'changes_requested':
      return { line: `${who} asked for changes to ${title}`, more: n.detail.note ? `“${n.detail.note}”` : n.ref }
    case 'outcome':
      if (n.event === 'published') return { line: `${title} was published`, more: [n.ref, n.actorLabel && `approved by ${n.actorLabel}`].filter(Boolean).join(' · ') }
      if (n.event === 'rejected') return { line: `${who} rejected ${title}`, more: n.detail.note ? `“${n.detail.note}”` : n.ref }
      // The app's own word for it: its document changed or was archived since
      return { line: `${title} is out of date, so it can’t be published`, more: n.ref }
    case 'decision':
      return {
        line: `${n.ref} needs confirming: ${n.title}`,
        more: `${n.detail.maker ?? 'The person who made it'} isn’t allowed to make it under the decision authority rules.`,
      }
    case 'acknowledge':
      return { line: `${title} has a new version for you to read`, more: [n.ref, 'Confirm you’ve read it'].filter(Boolean).join(' · ') }
    case 'review_due': {
      const due = n.detail.due ? ` on ${day(n.detail.due)}` : ''
      return {
        line: n.event === 'overdue' ? `${title} was due for review${due}` : `${title} is due for review${due}`,
        more: [n.ref, 'You own it'].filter(Boolean).join(' · '),
      }
    }
    case 'training': {
      const due = n.detail.due ? day(n.detail.due) : ''
      if (n.event === 'nudge') return { line: `${who} reminded you to finish ${title}`, more: n.detail.note ? `“${n.detail.note}”` : due ? `Due ${due}` : 'Find it under Training' }
      if (n.event === 'due' || n.event === 'overdue') {
        return {
          line: `${title} ${n.event === 'overdue' ? 'was' : 'is'} due${due ? ` on ${due}` : ''}`,
          more: n.detail.total ? `${n.detail.done ?? 0} of ${n.detail.total} documents done` : 'Find it under Training',
        }
      }
      return { line: `${title} is assigned to you`, more: [due ? `Due ${due}` : 'No due date', n.detail.optional ? 'Optional' : 'Required'].join(' · ') }
    }
  }
}

/** The unread count as the bell shows it: nothing at 0, "9+" above nine */
export function unreadBadge(n: number): string {
  return n <= 0 ? '' : n > 9 ? '9+' : String(n)
}

/** What the bell says to a screen reader, the number in words beside it */
export function bellLabel(n: number): string {
  return n > 0 ? `Notifications, ${n} unread` : 'Notifications, none unread'
}

/*
 * Reminders: what's still waiting on someone is told again on weekday mornings, as often as the
 * workspace chooses: every day, every 2 days, every 3 days, every week, or never.
 */

/** How often the workspace reminds people, in days; 0 is never. 3 until an owner or admin chooses */
export const REMINDER_DAYS = [1, 2, 3, 7, 0] as const
export type ReminderDays = (typeof REMINDER_DAYS)[number]
export const DEFAULT_REMINDER_DAYS: ReminderDays = 3

/** "every day", "every 2 days", "every week", "never": as the setting reads after its label */
export function reminderEvery(days: number): string {
  if (days <= 0) return 'never'
  if (days === 1) return 'every day'
  if (days === 7) return 'every week'
  return `every ${days} days`
}
