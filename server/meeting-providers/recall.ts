import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import type { MeetingStatus, Utterance } from '#shared/meetings'
import { MeetingProviderError, type MeetingProvider, type ProviderEvent, type ProviderTranscript } from './types'

/*
 * Recall.ai adapter (docs.recall.ai): its Meeting Bot API records the call and Recall.ai
 * Transcription (recallai_streaming) transcribes it, so no third transcription company sees
 * the audio. Server code only.
 *
 *   RECALL_API_KEY         API key (required)
 *   RECALL_WEBHOOK_SECRET  whsec_… workspace secret; verifies status and chat webhooks (required)
 *   RECALL_REGION          us-west-2 (pay-as-you-go, default), us-east-1, eu-central-1, ap-northeast-1
 *   RECALL_API_BASE        optional https base URL instead of the region's (a proxy, or a test double)
 *   RECALL_BAA_SIGNED      "true" only once a BAA with Recall covers the Meeting Bot API and
 *                          Recall.ai Transcription. Workspaces that handle PHI need it.
 */

const ID = 'recall'
const REGIONS = new Set(['us-east-1', 'us-west-2', 'eu-central-1', 'ap-northeast-1'])

function apiBase(): string {
  // A proxy in front of Recall, or a test double. https only
  const override = process.env.RECALL_API_BASE?.trim()
  if (override) {
    if (!override.startsWith('https://')) throw new MeetingProviderError(ID, 0, 'RECALL_API_BASE must be an https URL')
    return override.replace(/\/$/, '')
  }
  const region = process.env.RECALL_REGION?.trim() || 'us-west-2'
  if (!REGIONS.has(region)) throw new MeetingProviderError(ID, 0, `RECALL_REGION "${region}" is not a Recall.ai region`)
  return `https://${region}.recall.ai/api/v1`
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const key = process.env.RECALL_API_KEY
  if (!key) throw new MeetingProviderError(ID, 0, 'RECALL_API_KEY is not set')
  const res = await fetch(`${apiBase()}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new MeetingProviderError(ID, res.status, (await res.text().catch(() => '')).slice(0, 500))
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const bot = (id: string) => `/bot/${encodeURIComponent(id)}`

interface RecallBot {
  id: string
  recordings?: {
    id: string
    started_at?: string | null
    media_shortcuts?: { transcript?: { status?: { code?: string } | null; data?: { download_url?: string | null } | null } | null } | null
  }[]
}

/** One speaker turn in Recall's transcript download. Only the fields Sopee reads. */
export interface RecallSegment {
  participant?: { id?: number | string | null; name?: string | null } | null
  words?: { text?: string | null; start_timestamp?: { relative?: number | null; absolute?: string | null } | null }[] | null
}

export function recallSegmentsToUtterances(segments: RecallSegment[]): Utterance[] {
  const out: Utterance[] = []
  for (const seg of segments ?? []) {
    const words = (seg.words ?? []).filter((w) => w?.text && w.text.trim())
    if (!words.length) continue
    const first = words[0]!.start_timestamp
    out.push({
      speakerId: seg.participant?.id == null ? null : String(seg.participant.id),
      speakerName: seg.participant?.name?.trim() || null,
      text: words.map((w) => w.text!.trim()).join(' '),
      at: first?.absolute ?? null,
      offsetSec: first?.relative ?? null,
    })
  }
  return out
}

const humanize = (code: string) => {
  const s = code.replace(/[_-]+/g, ' ').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''
}

/**
 * How a Recall bot status code changes the meeting. Recall says codes and sub-codes can grow
 * without notice, so unknown ones change nothing rather than guess. `done` arrives as its own
 * event (finished), where the transcript import decides what happens.
 */
export function recallStatusChange(code: string, subCode: string | null | undefined): { status?: MeetingStatus; detail?: string | null } {
  switch (code) {
    case 'joining_call': return { status: 'joining', detail: null }
    case 'in_waiting_room': return { status: 'waiting_room', detail: 'Waiting for the host to let it in' }
    case 'in_call_not_recording': return { status: 'joining', detail: 'In the call, not recording yet' }
    case 'recording_permission_denied': return { detail: `The host didn’t allow recording${subCode ? ` (${humanize(subCode).toLowerCase()})` : ''}` }
    case 'in_call_recording': return { status: 'recording', detail: null }
    case 'call_ended': return { status: 'processing', detail: subCode ? humanize(subCode) : null }
    case 'fatal': return { status: 'failed', detail: subCode ? humanize(subCode) : 'The notetaker couldn’t join' }
    default: return {}
  }
}

export function parseRecallWebhook(body: any): ProviderEvent {
  const name = typeof body?.event === 'string' ? body.event : ''
  const externalId = body?.data?.bot?.id
  if (typeof externalId !== 'string' || !externalId) return { kind: 'ignored', reason: 'no bot' }
  if (name === 'participant_events.chat_message') {
    const text = body?.data?.data?.data?.text
    if (typeof text !== 'string') return { kind: 'ignored', reason: 'empty chat message' }
    return { kind: 'chat', externalId, from: String(body?.data?.data?.participant?.name ?? ''), text }
  }
  if (name === 'bot.done') return { kind: 'finished', externalId }
  if (name === 'transcript.done') return { kind: 'transcript_ready', externalId }
  if (name === 'transcript.failed') return { kind: 'transcript_failed', externalId, detail: 'The transcript couldn’t be made' }
  if (name.startsWith('bot.')) {
    const code = String(body?.data?.data?.code ?? name.slice(4))
    const at = typeof body?.data?.data?.updated_at === 'string' ? body.data.data.updated_at : new Date().toISOString()
    return {
      kind: 'status', externalId, at, ...recallStatusChange(code, body?.data?.data?.sub_code),
      recordingStarted: code === 'in_call_recording', callEnded: code === 'call_ended',
    }
  }
  return { kind: 'ignored', reason: `unhandled ${name || 'event'}` }
}

const TOLERANCE_SECONDS = 5 * 60

/**
 * Standard Webhooks, as Recall signs them: HMAC-SHA256 over "id.timestamp.body" keyed with the
 * base64 part of the whsec_ secret. Accounts from before Dec 2025 send the same scheme under
 * svix-* header names. Old timestamps are refused so a captured request can't be replayed.
 */
export function verifySignature(h: { id: string; timestamp: string; signature: string }, rawBody: string, secret: string, now = Date.now()) {
  if (!h.id || !h.timestamp || !h.signature || !secret.startsWith('whsec_')) return null
  const ts = Number(h.timestamp)
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > TOLERANCE_SECONDS) return null
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64')
  const expected = createHmac('sha256', key).update(`${h.id}.${h.timestamp}.${rawBody}`).digest()
  const ok = h.signature.split(' ').some((part) => {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig) return false
    const given = Buffer.from(sig, 'base64')
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
  return ok ? { id: h.id } : null
}

/** The bot's camera tile: a full-frame "Recording" notice, so people who never open the chat still see it */
async function tile(name: 'recording' | 'not-recording') {
  const raw = await useStorage('assets:server').getItemRaw(`notetaker/${name}.jpg`)
  return raw ? { kind: 'jpeg', b64_data: Buffer.from(raw as Uint8Array).toString('base64') } : undefined
}

export const recallProvider: MeetingProvider = {
  id: ID,
  label: 'Recall.ai',

  missingConfig: () => ['RECALL_API_KEY', 'RECALL_WEBHOOK_SECRET'].filter((v) => !process.env[v]),
  coveredByBaa: () => process.env.RECALL_BAA_SIGNED?.trim().toLowerCase() === 'true',

  async join(req) {
    const [recording, notRecording] = await Promise.all([tile('recording'), tile('not-recording')])
    const created = await call<RecallBot>('/bot/', {
      method: 'POST',
      body: {
        meeting_url: req.meetingUrl,
        bot_name: req.botName.slice(0, 100),
        chat: { on_bot_join: { send_to: 'everyone', message: req.announcement } },
        ...(recording && notRecording ? { automatic_video_output: { in_call_recording: recording, in_call_not_recording: notRecording } } : {}),
        recording_config: {
          transcript: { provider: { recallai_streaming: { mode: 'prioritize_accuracy', language_code: 'auto' } } },
          // Recall deletes its copy after this even if Sopee's own deletion never runs
          retention: { type: 'timed', hours: req.retentionHours },
          // chat messages, so anyone in the meeting can type "stop recording"
          realtime_endpoints: [{ type: 'webhook', url: req.eventsUrl, events: ['participant_events.chat_message'] }],
        },
        // leave rather than sit in an empty call or a waiting room nobody answers
        automatic_leave: { waiting_room_timeout: 600, noone_joined_timeout: 600 },
        metadata: { meeting_id: req.meetingId, org_id: req.orgId },
      },
    })
    return { externalId: created.id }
  },

  async leave(externalId) {
    try {
      await call(`${bot(externalId)}/leave_call/`, { method: 'POST' })
    } catch (e) {
      // Recall refuses a bot that has already left the call
      if (!(e instanceof MeetingProviderError && (e.status === 400 || e.status === 404))) throw e
    }
  },

  async say(externalId, message) {
    await call(`${bot(externalId)}/send_chat_message/`, { method: 'POST', body: { to: 'everyone', message } })
  },

  async transcript(externalId): Promise<ProviderTranscript> {
    const b = await call<RecallBot>(`${bot(externalId)}/`)
    const recordings = b.recordings ?? []
    if (!recordings.length) return { state: 'none', reason: 'Nothing was recorded' }
    const rec = recordings.find((r) => r.media_shortcuts?.transcript) ?? recordings[0]!
    const t = rec.media_shortcuts?.transcript
    const url = t?.data?.download_url
    if (url?.startsWith('https://')) {
      // A pre-signed link: the API key does not go with it
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new MeetingProviderError(ID, res.status, 'transcript download failed')
      const segments = await res.json()
      return { state: 'ready', utterances: recallSegmentsToUtterances(Array.isArray(segments) ? segments : []), startedAt: rec.started_at ?? null }
    }
    if (t?.status?.code === 'failed') return { state: 'none', reason: 'The transcript couldn’t be made' }
    return { state: 'pending' }
  },

  async deleteMedia(externalId) {
    try {
      await call(`${bot(externalId)}/delete_media/`, { method: 'POST' })
      return true
    } catch (e) {
      if (e instanceof MeetingProviderError) {
        if (e.status === 400) return false // still in the call
        if (e.status === 404 || e.status === 409) return true // already gone, or deletion under way
      }
      throw e
    }
  },

  verifyWebhook(event: H3Event, rawBody: string) {
    const secret = process.env.RECALL_WEBHOOK_SECRET ?? ''
    const header = (name: string) => getHeader(event, `webhook-${name}`) ?? getHeader(event, `svix-${name}`) ?? ''
    return verifySignature({ id: header('id'), timestamp: header('timestamp'), signature: header('signature') }, rawBody, secret)
  },

  parseWebhook: parseRecallWebhook,

  describeError(e) {
    if (e instanceof MeetingProviderError) {
      if (e.status === 507) return 'No notetaker was free right now. Try again in a few minutes.'
      if (e.status === 400) return 'The notetaker couldn’t use that meeting link.'
      if (e.status === 401 || e.status === 403) return 'The notetaker’s recording service refused Sopee’s key. An admin needs to check it.'
      if (e.status === 429) return 'Too many notetaker requests at once. Try again in a minute.'
    }
    return 'The notetaker couldn’t be reached. Try again.'
  },
}
