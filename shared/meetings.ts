/*
 * Meetings: the notetaker joins a call from a pasted link, says it is recording, and the
 * transcript is saved as a conversation. Which service records the call is a server detail
 * (server/utils/meeting-provider.ts); these are the provider-neutral rules, shared by the
 * server routes and the pages, so they live in one place and are unit tested.
 */
import { DETECTION_READS } from './decisions'

export type MeetingPlatform = 'zoom' | 'google_meet' | 'teams'
export type MeetingStatus = 'requested' | 'joining' | 'waiting_room' | 'recording' | 'processing' | 'done' | 'failed' | 'left' | 'cancelled'

export const PLATFORM_LABEL: Record<MeetingPlatform | 'other', string> = {
  zoom: 'Zoom', google_meet: 'Google Meet', teams: 'Microsoft Teams', other: 'Meeting',
}

/** Statuses where the notetaker is (or is about to be) in the call */
/** "Weekly ops sync", or "Zoom meeting" when it has no name */
export const meetingName = (m: { title: string; platform: string }) =>
  m.title || (m.platform in PLATFORM_LABEL && m.platform !== 'other' ? `${PLATFORM_LABEL[m.platform as MeetingPlatform]} meeting` : 'Meeting')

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
  return `Hi, I’m Sopee Notetaker. I’m recording and transcribing this meeting for ${org} so its decisions can be added to their procedures and it can answer questions in Sopee. Don’t want to be recorded? Type “stop recording” here and I’ll leave and delete the recording.`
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

/*
 * Transcripts people save from their meeting app. Three shapes are read:
 * - captions (WebVTT or SubRip), the speaker in a <v Name> tag or before a colon;
 * - one turn per line, "Maria Lopez: words", maybe after a timestamp;
 * - a heading per turn, "Maria Lopez  0:42" or "[Maria Lopez] 10:02:33", the words below it.
 * Timestamps count from the first one. Turns with no time of their own are placed after the turn
 * before at an ordinary speaking pace, so the order always holds.
 */
const CLOCK = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?`
const NAME = String.raw`\p{L}[\p{L}\p{M}\p{N}'’.\-() ]{0,38}[\p{L}\p{M}\p{N}.)]`
const CUE_TIME = new RegExp(String.raw`^\s*(${CLOCK})\s*-->`)
const CLOCK_ONLY = new RegExp(String.raw`^[\[(]?(${CLOCK})[\])]?$`)
const TURN_LINE = new RegExp(String.raw`^(?:[\[(]?(${CLOCK})[\])]?\s*[-–]?\s*)?(${NAME})\s*:\s+(.+)$`, 'u')
const TURN_HEADING = new RegExp(String.raw`^(?:\[(${NAME})\]|(${NAME}))\s+[\[(]?(${CLOCK})[\])]?$`, 'u')
const VOICE = /<v(?:\.[^\s>]*)?\s+([^>]+)>/
const WORDS_PER_SECOND = 2.5

const seconds = (clock: string) => {
  const [whole = '', fraction] = clock.split(/[.,]/)
  return whole.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) + (fraction ? Number(`0.${fraction}`) : 0)
}
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length
const plausibleName = (name: string) => wordCount(name) <= 5
const decode = (text: string) => text.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

interface Turn { name: string | null; text: string; clock: number | null }

function fromCaptions(blocks: string[][]): Turn[] {
  const turns: Turn[] = []
  let speaker: string | null = null
  for (const block of blocks) {
    const at = block.findIndex((l) => CUE_TIME.test(l))
    if (at < 0) continue
    const raw = block.slice(at + 1).join(' ')
    const voice = VOICE.exec(raw)?.[1]?.trim()
    let text = decode(raw).trim()
    const said = voice ? null : TURN_LINE.exec(text)
    if (voice) speaker = voice
    else if (said && !said[1] && plausibleName(said[2]!)) {
      speaker = said[2]!.trim()
      text = said[3]!
    }
    if (text) turns.push({ name: speaker, text, clock: seconds(CUE_TIME.exec(block[at]!)![1]!) })
  }
  return turns
}

function fromLines(lines: string[], headings: boolean): Turn[] {
  const turns: Turn[] = []
  let clock: number | null = null
  for (const line of lines) {
    const alone = CLOCK_ONLY.exec(line)
    if (alone) {
      clock = seconds(alone[1]!)
      continue
    }
    const heading = headings ? TURN_HEADING.exec(line) : null
    const said = headings ? null : TURN_LINE.exec(line)
    if (heading && plausibleName(heading[1] ?? heading[2]!)) {
      turns.push({ name: (heading[1] ?? heading[2]!).trim(), text: '', clock: seconds(heading[3]!) })
    } else if (said && plausibleName(said[2]!)) {
      turns.push({ name: said[2]!.trim(), text: said[3]!, clock: said[1] ? seconds(said[1]) : clock })
    } else if (turns.length) {
      const last = turns.at(-1)!
      last.text = last.text ? `${last.text} ${line}` : line
      continue
    }
    clock = null
  }
  return turns
}

/** The turns in a saved transcript, with seconds counted from its first timestamp. Empty when nobody is named in it. */
export function parseTranscript(raw: string): Utterance[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  let turns: Turn[]
  if (lines.some((l) => CUE_TIME.test(l))) {
    turns = fromCaptions(text.split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)))
  } else {
    const headings = lines.filter((l) => TURN_HEADING.test(l)).length
    const said = lines.filter((l) => TURN_LINE.test(l)).length
    turns = fromLines(lines, headings >= 2 && headings >= said)
  }
  turns = turns.filter((t) => t.text.trim())
  if (!turns.some((t) => t.name)) return []

  const first = turns.find((t) => t.clock != null)?.clock ?? 0
  let previous = -Infinity
  let base = 0
  let wordsSince = 0
  return turns.map((t) => {
    let offset: number
    if (t.clock != null) {
      base = Math.max(0, t.clock - first)
      wordsSince = 0
      offset = base
    } else {
      offset = base + wordsSince / WORDS_PER_SECOND
    }
    wordsSince += wordCount(t.text)
    offset = Math.max(offset, previous + 0.001)
    previous = offset
    return { speakerId: null, speakerName: t.name, text: t.text.trim(), at: null, offsetSec: Math.round(offset * 1000) / 1000 }
  })
}

/*
 * Meeting recordings someone uploads, which Amazon Transcribe turns into text. These are the
 * formats Transcribe reads, each stored with one content type, and the largest Sopee takes:
 * about four hours of compressed audio, more than decision detection reads from one meeting.
 */
export const AUDIO_FORMATS = {
  mp3: { type: 'audio/mpeg', types: ['audio/mpeg', 'audio/mp3'] },
  m4a: { type: 'audio/mp4', types: ['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac'] },
  mp4: { type: 'video/mp4', types: ['video/mp4'] },
  wav: { type: 'audio/wav', types: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'] },
  flac: { type: 'audio/flac', types: ['audio/flac', 'audio/x-flac'] },
  ogg: { type: 'audio/ogg', types: ['audio/ogg', 'audio/opus', 'application/ogg'] },
  webm: { type: 'audio/webm', types: ['audio/webm', 'video/webm'] },
  amr: { type: 'audio/amr', types: ['audio/amr'] },
} as const
export type AudioFormat = keyof typeof AUDIO_FORMATS
export const AUDIO_MAX_BYTES = 500 * 1024 * 1024
export const AUDIO_ACCEPT = Object.keys(AUDIO_FORMATS).map((f) => `.${f}`).join(',') + ',audio/*'

/** The recording's format, from its file name and then its type; null if Transcribe can't read it */
export function audioFormat(name: string, type: string): AudioFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  const byExt = ext === 'oga' || ext === 'opus' ? 'ogg' : ext === 'aac' ? 'm4a' : ext
  if (byExt && Object.hasOwn(AUDIO_FORMATS, byExt)) return byExt as AudioFormat
  const t = type.toLowerCase().split(';')[0]!.trim()
  return (Object.keys(AUDIO_FORMATS) as AudioFormat[]).find((f) => (AUDIO_FORMATS[f].types as readonly string[]).includes(t)) ?? null
}

/** Where a meeting's recording and Transcribe's output are kept until Sopee has the text */
export const recordingKey = (meetingId: string, format: AudioFormat) => `audio/${meetingId}.${format}`
export const transcribeOutputKey = (meetingId: string) => `transcripts/${meetingId}.json`
/** The meeting a recording belongs to, from its key; null for any other key */
export function recordingOf(key: string): { meetingId: string; format: AudioFormat } | null {
  const m = /^audio\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([a-z0-9]+)$/.exec(key)
  return m && Object.hasOwn(AUDIO_FORMATS, m[2]!) ? { meetingId: m[1]!, format: m[2] as AudioFormat } : null
}

interface TranscribeItem {
  type?: string
  start_time?: string
  speaker_label?: string
  alternatives?: { content?: string }[]
}

/**
 * Amazon Transcribe's output → utterances: a new one each time the speaker changes, timed from
 * the start of the recording. Speakers are Transcribe's labels (spk_0, spk_1), which become
 * "Speaker 1", "Speaker 2". Older outputs keep the labels only under speaker_labels; both are read.
 */
export function transcribeToUtterances(output: unknown): Utterance[] {
  const results = (output as { results?: { items?: TranscribeItem[]; speaker_labels?: { segments?: { items?: TranscribeItem[] }[] } } } | null)?.results
  const items = Array.isArray(results?.items) ? results.items : []
  const labelAt = new Map<string, string>()
  for (const seg of results?.speaker_labels?.segments ?? []) {
    for (const it of seg.items ?? []) if (it.start_time && it.speaker_label) labelAt.set(it.start_time, it.speaker_label)
  }
  const out: Utterance[] = []
  let speaker: string | null = null
  for (const it of items) {
    const word = it.alternatives?.[0]?.content?.trim()
    if (!word) continue
    const current = out.at(-1)
    if (it.type === 'punctuation') {
      if (current) current.text += word
      continue
    }
    const label: string | null = it.speaker_label ?? (it.start_time ? labelAt.get(it.start_time) : undefined) ?? speaker
    const at = Number(it.start_time)
    if (!current || label !== speaker) {
      out.push({ speakerId: label, speakerName: null, text: word, at: null, offsetSec: Number.isFinite(at) ? at : (current?.offsetSec ?? 0) })
      speaker = label
    } else {
      current.text += ` ${word}`
    }
  }
  return out
}

/** Why a transcript is more than decision detection reads from one meeting, or null if it fits */
export function transcriptTooLong(messages: Pick<TranscriptMessage, 'author_name' | 'body'>[]): string | null {
  if (messages.length > DETECTION_READS.messages) {
    return `It has ${messages.length} speaker turns, and Sopee reads up to ${DETECTION_READS.messages} from one meeting. Split it into parts and add each one.`
  }
  // Each line also carries its number, date, time and the speaker's role
  const chars = messages.reduce((sum, m) => sum + m.author_name.length + m.body.length + 60, 0)
  if (chars > DETECTION_READS.chars) return 'It’s longer than Sopee reads from one meeting, about two hours of talk. Split it into parts and add each one.'
  return null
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
