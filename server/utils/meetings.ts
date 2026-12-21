import { queueDetection } from '../services/jobs'
import { meetingName, retentionLabel, transcriptToMessages, type TranscriptMessage } from '#shared/meetings'
import type { Tables } from '#shared/types/db'

/*
 * What happens to a meeting after the notetaker has been in it, whichever provider recorded it:
 * the transcript becomes a "meeting" conversation (decision detection is queued for it), the
 * provider's copy is deleted as soon as Sopee has the text, and transcripts are deleted again
 * under the workspace's retention policy. All of it is safe to run more than once, because
 * providers retry webhooks.
 */

type Meeting = Tables<'meeting'>

/** How long the provider may keep its copy if Sopee's own deletion never runs */
export const providerRetentionHours = (handlesPhi: boolean) => (handlesPhi ? 24 : 72)

/**
 * Deletes the provider's copy of the recording. False while the bot is still in the call
 * (it is tried again when the bot finishes, and by the retention run).
 */
export async function deleteProviderMedia(m: Pick<Meeting, 'id' | 'provider' | 'external_id' | 'media_deleted_at'>): Promise<boolean> {
  if (!m.external_id || m.media_deleted_at) return true
  // A recording someone uploaded is Sopee's own copy, in the recordings bucket
  const gone = m.provider === 'upload'
    ? recordingsConfigured() && await deleteRecording(m.id)
    : await meetingProvider(m.provider).deleteMedia(m.external_id)
  if (gone) await admin().from('meeting').update({ media_deleted_at: new Date().toISOString() }).eq('id', m.id)
  return gone
}

async function tryDeleteProviderMedia(m: Meeting) {
  try {
    await deleteProviderMedia(m)
  } catch (e) {
    console.warn('[meetings] provider media deletion failed; the retention run retries it', m.id, e instanceof Error ? e.message : e)
  }
}

export async function importMeetingTranscript(meetingId: string): Promise<'done' | 'pending' | 'empty' | 'discarded'> {
  const db = admin()
  const { data: m } = await db.from('meeting').select('*').eq('id', meetingId).maybeSingle()
  if (!m?.external_id) return 'empty'
  // An uploaded recording's transcript comes from the transcription workflow instead
  if (m.provider === 'upload') return m.conversation_id ? 'done' : 'pending'
  // Someone in the meeting asked it to stop, or a member removed it and discarded the recording
  if (m.status === 'cancelled') {
    await tryDeleteProviderMedia(m)
    return 'discarded'
  }
  if (m.conversation_id || m.transcript_deleted_at) {
    await tryDeleteProviderMedia(m)
    return 'done'
  }

  const t = await meetingProvider(m.provider).transcript(m.external_id)
  if (t.state === 'pending') {
    await db.from('meeting').update({ status: 'processing', status_detail: 'Preparing the transcript' }).eq('id', m.id)
    return 'pending'
  }
  const messages = t.state === 'ready' ? transcriptToMessages(t.utterances, t.startedAt ?? m.started_at ?? m.created_at) : []
  if (!messages.length) {
    await db.from('meeting').update({
      status: 'done', status_detail: t.state === 'none' ? t.reason : 'Nobody spoke while the notetaker was recording',
      ended_at: m.ended_at ?? new Date().toISOString(),
    }).eq('id', m.id)
    await tryDeleteProviderMedia(m)
    return 'empty'
  }

  const name = meetingName(m)
  const { data: conv, error: convError } = await db.from('conversation').upsert(
    { org_id: m.org_id, source: 'meeting', channel: name, title: m.title, external_id: `${m.provider}:${m.external_id}`, started_at: messages[0]!.sent_at },
    { onConflict: 'org_id,source,external_id' },
  ).select('id').single()
  if (convError || !conv) throw new Error(`conversation upsert failed: ${convError?.code} ${convError?.message}`)

  // A retry after a partial import finds the messages already there. Each line's expiry is set
  // by the database from the workspace's retention policy.
  const { count } = await db.from('message').select('id', { count: 'exact', head: true }).eq('conversation_id', conv.id)
  if (!count) {
    const { error } = await db.from('message').insert(messages.map((msg) => ({ ...msg, org_id: m.org_id, conversation_id: conv.id })))
    if (error) throw new Error(`message insert failed: ${error.code} ${error.message}`)
  }

  // Stopped while the transcript was being fetched: keep nothing
  const { data: latest } = await db.from('meeting').select('status').eq('id', m.id).single()
  if (latest?.status === 'cancelled') {
    await db.from('meeting').update({ conversation_id: conv.id }).eq('id', m.id)
    await deleteMeetingTranscript({ ...m, conversation_id: conv.id }, 'Discarded when the recording was stopped')
    return 'discarded'
  }

  await db.from('meeting').update({
    conversation_id: conv.id, status: 'done', status_detail: null, ended_at: m.ended_at ?? messages.at(-1)!.sent_at,
  }).eq('id', m.id)
  await queueDetection(m.org_id, conv.id)
  await db.from('audit_event').insert({
    org_id: m.org_id, actor_user_id: null, actor_label: 'Sopee', action: 'meeting.transcribed',
    target_type: 'meeting', target_id: m.id, target_label: name, detail: { lines: messages.length },
  })
  // Sopee has the text now; the provider's audio, video and transcript aren't needed
  await tryDeleteProviderMedia({ ...m, conversation_id: conv.id })
  return 'done'
}

/**
 * Takes the notetaker out and throws away what it recorded: used when someone in the meeting
 * asks it to stop, or a member removes it with "discard". The provider's copy is deleted once
 * the bot has left (it can't be while the bot is still in the call).
 */
export async function discardMeeting(m: Meeting, detail: string) {
  const db = admin()
  // Marked first, so a "finished" event arriving while it leaves can't import the transcript.
  // ended_at stays empty until it has left, so a failed leave can be retried (stillLeaving).
  await db.from('meeting').update({ status: 'cancelled', status_detail: detail }).eq('id', m.id)
  if (m.external_id) await meetingProvider(m.provider).leave(m.external_id)
  await db.from('meeting').update({ ended_at: m.ended_at ?? new Date().toISOString() }).eq('id', m.id)
  if (m.conversation_id) await deleteMeetingTranscript({ ...m, status: 'cancelled' }, 'Discarded when the recording was stopped')
  await tryDeleteProviderMedia(m)
}

/** Deletes Sopee's copy of a meeting transcript. Decisions and SOP changes made from it stay. */
export async function deleteMeetingTranscript(m: Meeting, note: string) {
  const db = admin()
  if (m.conversation_id) {
    const { error } = await db.from('message').delete().eq('conversation_id', m.conversation_id)
    if (error) throw new Error(`message delete failed: ${error.code} ${error.message}`)
    await db.from('conversation').update({ content_deleted_at: new Date().toISOString(), content_deleted_note: note.slice(0, 200) }).eq('id', m.conversation_id)
  }
  await db.from('meeting').update({ transcript_deleted_at: new Date().toISOString() }).eq('id', m.id)
  await tryDeleteProviderMedia(m)
}

/**
 * Deletes a meeting from Sopee altogether: what the recording service or bucket still holds, the
 * transcript with its search index, a reading for decisions still waiting, and the meeting itself.
 * Only for a meeting no decision came from (decisionsFrom), so no decision loses its source.
 */
export async function deleteMeeting(m: Meeting) {
  const db = admin()
  await tryDeleteProviderMedia(m)
  if (m.conversation_id) {
    await db.from('job').delete().eq('kind', 'detect_decisions').eq('status', 'queued').contains('payload', { conversation_id: m.conversation_id })
    const { error } = await db.from('conversation').delete().eq('id', m.conversation_id)
    if (error) throw new Error(`conversation delete failed: ${error.code} ${error.message}`)
  }
  const { error } = await db.from('meeting').delete().eq('id', m.id)
  if (error) throw new Error(`meeting delete failed: ${error.code} ${error.message}`)
}

/** How many decisions Sopee found in a meeting's transcript */
export async function decisionsFrom(m: Meeting): Promise<number> {
  if (!m.conversation_id) return 0
  const { count } = await admin().from('decision').select('id', { count: 'exact', head: true }).eq('conversation_id', m.conversation_id)
  return count ?? 0
}

/** Marks an uploaded recording as not transcribed, says why, and deletes what reached the bucket */
export async function failRecording(m: Meeting, detail: string) {
  const db = admin()
  await db.from('meeting').update({ status: 'failed', status_detail: detail.slice(0, 500) }).eq('id', m.id)
  await db.from('audit_event').insert({
    org_id: m.org_id, actor_user_id: null, actor_label: 'Sopee', action: 'meeting.recording_failed',
    target_type: 'meeting', target_id: m.id, target_label: meetingName(m), detail: { reason: detail.slice(0, 300) },
  })
  await tryDeleteProviderMedia(m)
}

/** Each transcript or recording someone adds is read by the model, so one person adds at most this many an hour */
const ADDED_PER_HOUR = 10

/**
 * Stops someone who has added too many transcripts and recordings in the last hour. Counted from
 * the audit log, so deleting what they added doesn't make room for more.
 */
export async function limitAdded(userId: string) {
  const { count } = await admin().from('audit_event').select('id', { count: 'exact', head: true })
    .eq('actor_user_id', userId).in('action', ['meeting.transcript_added', 'meeting.recording_added']).gte('at', new Date(Date.now() - 3600_000).toISOString())
  if ((count ?? 0) >= ADDED_PER_HOUR) throw createError({ statusCode: 429, statusMessage: 'You’ve added a lot of transcripts and recordings in the last hour. Try again a little later.' })
}

/**
 * Keeps a transcript someone added (pasted, uploaded, or transcribed from their recording) as the
 * meeting's "meeting" conversation, and queues decision detection for it. Leaves nothing behind
 * if it fails; the meeting itself is the caller's to clean up.
 */
export async function keepAddedTranscript(m: Pick<Meeting, 'id' | 'org_id' | 'title' | 'platform'>, messages: TranscriptMessage[]): Promise<string> {
  const db = admin()
  const label = meetingName(m)
  let conversationId: string | null = null
  try {
    const { data: conv, error: convError } = await db.from('conversation').insert({
      org_id: m.org_id, source: 'meeting', channel: label, title: m.title, external_id: `upload:${m.id}`, started_at: messages[0]!.sent_at,
    }).select('id').single()
    if (convError || !conv) throw new Error(`conversation insert failed: ${convError?.code} ${convError?.message}`)
    conversationId = conv.id
    for (let i = 0; i < messages.length; i += 500) {
      const { error: msgError } = await db.from('message').insert(messages.slice(i, i + 500).map((msg) => ({ ...msg, org_id: m.org_id, conversation_id: conv.id })))
      if (msgError) throw new Error(`message insert failed: ${msgError.code} ${msgError.message}`)
    }
    const { error: linkError } = await db.from('meeting').update({ conversation_id: conv.id }).eq('id', m.id)
    if (linkError) throw new Error(`meeting update failed: ${linkError.code} ${linkError.message}`)
  } catch (e) {
    if (conversationId) await db.from('conversation').delete().eq('id', conversationId)
    throw e
  }
  await queueDetection(m.org_id, conversationId)
  return conversationId
}

/** Why a transcript added now would be deleted at once under the workspace's retention policy, or null */
export async function pastRetention(orgId: string, lastLineAt: string): Promise<string | null> {
  const { data: org } = await admin().from('organization').select('meeting_retention_days').eq('id', orgId).single()
  const days = org?.meeting_retention_days
  if (days == null || Date.parse(lastLineAt) + days * 86_400_000 > Date.now()) return null
  return `This workspace keeps meeting transcripts for ${retentionLabel(days).toLowerCase()}, so one from then would be deleted as soon as it was added`
}

let lastRun = 0

/**
 * The retention run: deletes transcript lines past the workspace's retention, retries provider
 * deletions that couldn't happen yet, and picks up transcripts whose webhook never arrived.
 * Members never see expired lines even before this runs (the database hides them).
 * Runs from POST /api/maintenance/retention on a schedule, and opportunistically (at most every
 * ten minutes per server) from the meeting routes.
 */
export async function runRetention(opts: { force?: boolean } = {}) {
  if (!opts.force && Date.now() - lastRun < 10 * 60_000) return null
  lastRun = Date.now()
  const db = admin()
  const { data: purged, error } = await db.rpc('purge_expired_transcripts')
  if (error) throw new Error(`purge failed: ${error.code} ${error.message}`)

  const { data: pending } = await db.from('meeting').select('*')
    .is('media_deleted_at', null).not('external_id', 'is', null)
    // only once the transcript is in Sopee or isn't wanted: never before a removed bot's import
    .in('status', ['done', 'failed', 'cancelled'])
    .order('created_at').limit(25)
  let mediaDeleted = 0
  for (const m of pending ?? []) {
    try {
      if (await deleteProviderMedia(m)) mediaDeleted++
    } catch (e) {
      console.warn('[retention] provider media deletion failed', m.id, e instanceof Error ? e.message : e)
    }
  }

  const stale = new Date(Date.now() - 15 * 60_000).toISOString()
  const { data: stuck } = await db.from('meeting').select('id').in('status', ['processing', 'left']).is('conversation_id', null).lt('ended_at', stale).limit(10)
  let imported = 0
  for (const m of stuck ?? []) {
    try {
      if ((await importMeetingTranscript(m.id)) === 'done') imported++
    } catch (e) {
      console.warn('[retention] transcript import retry failed', m.id, e instanceof Error ? e.message : e)
    }
  }
  // Uploaded recordings whose transcription never came back
  let recordingsFailed = 0
  const { data: lost } = await db.from('meeting').select('*').eq('provider', 'upload').eq('status', 'processing')
    .is('conversation_id', null).not('external_id', 'is', null).lt('created_at', new Date(Date.now() - 6 * 3600_000).toISOString()).limit(25)
  for (const m of lost ?? []) {
    try {
      await failRecording(m, 'The recording wasn’t transcribed in time. Try adding it again.')
      recordingsFailed++
    } catch (e) {
      console.warn('[retention] stalled recording not marked', m.id, e instanceof Error ? e.message : e)
    }
  }
  return { purgedLines: purged ?? 0, mediaDeleted, imported, recordingsFailed }
}

/** Fire-and-forget retention for request handlers; never fails the request */
export function runRetentionSoon() {
  runRetention().catch((e) => console.warn('[retention]', e instanceof Error ? e.message : e))
}
