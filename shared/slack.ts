/*
 * Reading Slack messages into Sopee's conversations. Pure functions, no I/O: the webhook in
 * server/api/webhooks/slack.post.ts does the fetching and storing.
 */

/** Message kinds that are people talking. Joins, topic changes, bots and the like are skipped */
const SPOKEN_SUBTYPES = new Set([undefined, '', 'thread_broadcast', 'file_share', 'me_message'])

export interface SlackMessageEvent {
  type: 'message'
  subtype?: string
  channel: string
  user?: string
  bot_id?: string
  text?: string
  ts: string
  thread_ts?: string
  message?: { user?: string; bot_id?: string; text?: string; ts: string; thread_ts?: string }
  previous_message?: { ts: string; thread_ts?: string }
  deleted_ts?: string
}

export type SlackChange =
  | { kind: 'said'; channel: string; user: string; text: string; ts: string; thread: string | null }
  | { kind: 'edited'; channel: string; text: string; ts: string; thread: string | null }
  | { kind: 'deleted'; channel: string; ts: string }
  | { kind: 'ignored'; reason: string }

/** What a Slack message event means for Sopee */
export function slackChange(ev: SlackMessageEvent): SlackChange {
  if (ev?.type !== 'message' || typeof ev.channel !== 'string') return { kind: 'ignored', reason: 'not a message' }
  if (ev.subtype === 'message_changed') {
    const m = ev.message
    if (!m?.ts || m.bot_id) return { kind: 'ignored', reason: 'bot or empty edit' }
    return { kind: 'edited', channel: ev.channel, text: m.text ?? '', ts: m.ts, thread: threadOf(m.ts, m.thread_ts) }
  }
  if (ev.subtype === 'message_deleted') {
    const ts = ev.deleted_ts ?? ev.previous_message?.ts
    return ts ? { kind: 'deleted', channel: ev.channel, ts } : { kind: 'ignored', reason: 'no message to delete' }
  }
  if (!SPOKEN_SUBTYPES.has(ev.subtype)) return { kind: 'ignored', reason: `subtype ${ev.subtype}` }
  if (ev.bot_id || !ev.user) return { kind: 'ignored', reason: 'bot' }
  if (!ev.ts) return { kind: 'ignored', reason: 'no timestamp' }
  return { kind: 'said', channel: ev.channel, user: ev.user, text: ev.text ?? '', ts: ev.ts, thread: threadOf(ev.ts, ev.thread_ts) }
}

/** A reply's thread, or null for a message posted to the channel (including a thread's first message) */
function threadOf(ts: string, threadTs: string | undefined) {
  return threadTs && threadTs !== ts ? threadTs : null
}

/** Slack's message timestamp ("1733750400.000200") as a Date */
export function slackTime(ts: string): Date {
  const n = Number(ts)
  return Number.isFinite(n) && n > 0 ? new Date(Math.round(n * 1000)) : new Date()
}

/**
 * The Sopee conversation a message belongs to: a thread is one conversation; messages posted to
 * the channel are grouped by day in the workspace's time zone.
 */
export function slackConversationKey(channel: string, ts: string, thread: string | null, timeZone: string): string {
  return thread ? `${channel}:t:${thread}` : `${channel}:d:${dayKey(slackTime(ts), timeZone)}`
}

export function dayKey(at: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  } catch {
    return at.toISOString().slice(0, 10)
  }
}

/** User ids mentioned in a message, so their names can be looked up */
export function slackMentions(text: string): string[] {
  return [...new Set([...text.matchAll(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g)].map((m) => m[1]!))]
}

/**
 * Slack's markup as plain text: mentions become names, links keep their label and address,
 * and escaped characters are restored.
 */
export function slackText(text: string, names: Record<string, string> = {}): string {
  return text
    .replace(/<@([A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id: string, label?: string) => `@${names[id] || label || 'someone'}`)
    .replace(/<#([A-Z0-9]+)(?:\|([^>]*))?>/g, (_, _id: string, label?: string) => `#${label || 'channel'}`)
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, '@$1')
    .replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g, (_, label?: string) => label || '@group')
    .replace(/<!date\^\d+\^[^|>]*\|([^>]*)>/g, '$1')
    .replace(/<((?:https?|mailto):[^|>]+)\|([^>]+)>/g, (_, url: string, label: string) => (label === url ? url : `${label} (${url})`))
    .replace(/<((?:https?|mailto):[^>]+)>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trim()
}

/** A short title for a thread, from its first message */
export function threadTitle(text: string, channelName: string): string {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  if (!line) return `Thread in #${channelName}`
  return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line
}
