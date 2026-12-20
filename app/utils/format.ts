/*
 * Pure formatters with an explicit clock and zone. Components use useFormat(), which binds the
 * hydrated `now` and time zone so server and client render the same text.
 */
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

export function timeAgo(iso: string, from: number, timeZone = 'UTC'): string {
  const seconds = Math.round((new Date(iso).getTime() - from) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return 'just now'
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour')
  if (abs < 86_400 * 30) return rtf.format(Math.round(seconds / 86_400), 'day')
  return new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone })
}

export function clockTime(iso: string, timeZone = 'UTC'): string {
  return new Date(iso).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', timeZone })
}

export function shortDate(iso: string, timeZone = 'UTC'): string {
  return new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone })
}

const dayKey = (t: number, timeZone: string) => new Date(t).toLocaleDateString('en-CA', { timeZone })

/** "Today", "Yesterday", or a short weekday date (with the year when it isn't this year). */
export function dayLabel(iso: string, from: number, timeZone = 'UTC'): string {
  const day = dayKey(new Date(iso).getTime(), timeZone)
  if (day === dayKey(from, timeZone)) return 'Today'
  if (day === dayKey(from - 86_400_000, timeZone)) return 'Yesterday'
  const sameYear = day.slice(0, 4) === dayKey(from, timeZone).slice(0, 4)
  return new Date(iso).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone })
}

/**
 * A calendar day (YYYY-MM-DD, no time or zone) as "Jan 1, 2027", or "Jan 1" in the current year.
 * Formatted in UTC because the string is already a day: a local zone could shift it by one.
 */
export function calendarDay(day: string, from: number, timeZone = 'UTC'): string {
  const sameYear = day.slice(0, 4) === dayKey(from, timeZone).slice(0, 4)
  return new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' })
}

/** Today's date in a zone, as YYYY-MM-DD */
export function todayIn(from: number, timeZone = 'UTC'): string {
  return dayKey(from, timeZone)
}

/** The calendar day a version label names: "2026-12-09.2" → "2026-12-09" */
export const labelDay = (label: string) => label.slice(0, 10)

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`
}

export const sourceLabel: Record<string, string> = {
  slack: 'Slack',
  teams: 'Microsoft Teams',
  meeting: 'Meeting',
  zoom: 'Zoom',
  google_meet: 'Google Meet',
  transcript: 'Transcript',
}

export const platformLabel: Record<string, string> = {
  sopee: 'Sopee',
  google_docs: 'Google Docs',
  notion: 'Notion',
  confluence: 'Confluence',
  sharepoint: 'SharePoint',
  word: 'Microsoft Word',
}

/** A file's size the way people say it: "840 KB", "42 MB", "1.2 GB" */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}
