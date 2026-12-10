/*
 * Meetings: the notetaker joins a call from a pasted link, says it is recording, and the
 * transcript is saved as a conversation. Which service records the call is a server detail
 * (server/utils/meeting-provider.ts); these are the provider-neutral rules, shared by the
 * server routes and the pages, so they live in one place and are unit tested.
 */

export type MeetingPlatform = 'zoom' | 'google_meet' | 'teams'
export type MeetingStatus = 'requested' | 'joining' | 'waiting_room' | 'recording' | 'processing' | 'done' | 'failed' | 'left' | 'cancelled'

export const PLATFORM_LABEL: Record<MeetingPlatform | 'other', string> = {
  zoom: 'Zoom', google_meet: 'Google Meet', teams: 'Microsoft Teams', other: 'Meeting',
}

/** Statuses where the notetaker is (or is about to be) in the call */
export const LIVE_STATUSES: MeetingStatus[] = ['requested', 'joining', 'waiting_room', 'recording']
export const isLive = (s: string) => (LIVE_STATUSES as string[]).includes(s)
/** Discarded, but the notetaker hasn't confirmed leaving yet: leaving can be retried */
export const stillLeaving = (m: { status: string; ended_at: string | null }) => m.status === 'cancelled' && !m.ended_at

export const NOTETAKER_NAME = 'Sopee Notetaker (recording)'

/**
 * Which platform a pasted link is for, or null when the notetaker can't join it.
 * Only https links on the platforms' own domains: anything else could send the bot somewhere odd.
 */
export function meetingPlatform(raw: string): MeetingPlatform | null {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  const host = u.hostname.toLowerCase()
  const on = (domain: string) => host === domain || host.endsWith(`.${domain}`)
  if ((on('zoom.us') || on('zoom.com') || on('zoomgov.com')) && /^\/(j|my|wc|s)\//.test(u.pathname)) return 'zoom'
  if (host === 'meet.google.com' && /^\/[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}\/?$/i.test(u.pathname)) return 'google_meet'
  if ((host === 'teams.microsoft.com' || host === 'teams.live.com') && /\/(l\/meetup-join|meet)\//.test(u.pathname)) return 'teams'
  return null
}

/** What the notetaker posts in the meeting chat as it joins, so everyone knows it is recording. */
export function notetakerAnnouncement(orgName: string): string {
  const org = orgName.trim().slice(0, 80) || 'this workspace'
  // Google Meet allows 500 characters; this stays well under
  return `Hi, I’m Sopee Notetaker. I’m recording and transcribing this meeting for ${org} so its decisions can be added to their procedures. Don’t want to be recorded? Type “stop recording” here and I’ll leave and delete the recording.`
}

/** What it posts before leaving when someone asks it to stop. */
export const NOTETAKER_STOPPING = 'Stopping. I’m leaving now and deleting the recording, so nothing from this meeting is kept.'

const STOP_MESSAGES = new Set([
  'stop', 'sopee stop', 'notetaker stop', 'no recording', 'opt out', 'i opt out', 'i do not consent', 'i dont consent',
])
const STOP_PHRASES = ['stop recording', 'stop the recording', 'do not record', 'dont record', 'not consent to', 'dont consent to']

/**
 * Whether a chat message asks the notetaker to stop. Anyone in the meeting can, and the
 * recording is then discarded, so this errs towards stopping: "stop recording" anywhere in a
 * message counts, a bare "stop" counts, ordinary talk about stopping something else doesn't.
 */
export function isStopRequest(text: string): boolean {
  const t = text.normalize('NFKC').toLowerCase()
    .replace(/<[^>]*>/g, ' ') // Teams sends formatted messages as HTML
    .replace(/[\u2018\u2019\u02bc']/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  if (STOP_MESSAGES.has(t)) return true
  if (/(^| )(dont|do not) want to be recorded/.test(t)) return true
  return STOP_PHRASES.some((p) => ` ${t} `.includes(` ${p} `))
}

/** Retention choices offered in Settings, in days; null keeps transcripts until someone deletes them. */
export const RETENTION_CHOICES: (number | null)[] = [7, 30, 90, 180, 365, 730, null]

export function retentionLabel(days: number | null | undefined): string {
  if (days == null) return 'Until deleted'
  if (days % 365 === 0) return days === 365 ? '1 year' : `${days / 365} years`
  return days === 1 ? '1 day' : `${days} days`
}

/**
 * One stretch of speech, as any recording provider reports it. Providers turn their own
 * transcript format into these; nothing below knows which provider made them.
 */
export interface Utterance {
  /** The provider's id for the speaker, stable within one meeting */
  speakerId: string | null
  speakerName: string | null
  text: string
  /** When it was said, if the provider knows the wall-clock time */
  at: string | null
  /** Seconds from the start of the recording */
  offsetSec: number | null
}

export interface TranscriptMessage {
  author_name: string
  author_external_id: string | null
  body: string
  sent_at: string
}

/**
 * Transcript → conversation messages: one message per speaker turn, consecutive turns by the
 * same speaker merged. Unnamed speakers become "Speaker 1", "Speaker 2" in order of first words.
 */
export function transcriptToMessages(utterances: Utterance[], startedAt: string): TranscriptMessage[] {
  const start = Date.parse(startedAt) || Date.now()
  const speakerNo = new Map<string, number>()
  const out: (TranscriptMessage & { key: string })[] = []
  for (const u of utterances ?? []) {
    const body = (u.text ?? '').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim()
    if (!body) continue
    const named = u.speakerName?.trim() || null
    const key = u.speakerId ?? named ?? 'unknown'
    if (!speakerNo.has(key)) speakerNo.set(key, speakerNo.size + 1)
    const at = u.at && !Number.isNaN(Date.parse(u.at))
      ? new Date(u.at).toISOString()
      : new Date(start + Math.max(0, u.offsetSec ?? 0) * 1000).toISOString()
    const prev = out.at(-1)
    if (prev && prev.key === key) {
      prev.body = `${prev.body} ${body}`
      continue
    }
    out.push({ key, author_name: named || `Speaker ${speakerNo.get(key)}`, author_external_id: u.speakerId, body, sent_at: at })
  }
  return out.map(({ key: _key, ...m }) => m)
}

/** Each speaker's share of the words spoken, largest first. */
export function speakerShares(messages: { author: string; text: string }[]): { name: string; words: number; share: number }[] {
  const counts = new Map<string, number>()
  for (const m of messages) counts.set(m.author, (counts.get(m.author) ?? 0) + (m.text.trim() ? m.text.trim().split(/\s+/).length : 0))
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  return [...counts.entries()]
    .map(([name, words]) => ({ name, words, share: total ? words / total : 0 }))
    .sort((a, b) => b.words - a.words)
}

/** "0:42", "12:05" or "1:02:03" for an offset in seconds */
export function clockOffset(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** "31 min", "1 h 5 min", or "under a minute" */
export function durationLabel(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 1) return 'under a minute'
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
}
