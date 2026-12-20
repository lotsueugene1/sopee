import { z } from 'zod'
import { meetingName, recordingOf, transcribeToUtterances, transcriptToMessages, transcriptTooLong } from '#shared/meetings'

const Body = z.object({
  key: z.string().max(200),
  status: z.enum(['done', 'failed']),
  reason: z.string().max(2000).optional(),
})

/**
 * Called by the transcription workflow (infra/aws.yaml) when Amazon Transcribe has finished with
 * a recording, with `Authorization: Bearer <CRON_SECRET>`. Keeps the transcript as the meeting's
 * conversation and queues decision detection, then deletes the recording and Transcribe's
 * output. Safe to call more than once: the workflow retries when the app doesn't answer.
 */
export default defineEventHandler(async (event) => {
  if (!fromWorkflow(event)) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const rec = recordingOf(parsed.data.key)
  if (!rec) throw createError({ statusCode: 400, statusMessage: 'Not a recording' })

  const db = admin()
  const { data: m } = await db.from('meeting').select('*').eq('id', rec.meetingId).maybeSingle()
  // Cancelled, removed or already handled: nothing more to keep, and nothing should be left in the bucket
  if (!m || m.provider !== 'upload' || m.external_id !== parsed.data.key || m.status !== 'processing' || m.conversation_id) {
    if (m) await deleteProviderMedia(m)
    else await deleteRecording(rec.meetingId)
    return { ok: true, kept: false }
  }

  if (parsed.data.status === 'failed') {
    const reason = parsed.data.reason?.replace(/\s+/g, ' ').trim()
    await failRecording(m, `Amazon Transcribe couldn’t transcribe it${reason ? `: ${reason.slice(0, 300)}` : '.'}`)
    return { ok: true, kept: false }
  }

  const output = await readTranscribeOutput(m.id)
  if (!output) {
    await failRecording(m, 'Amazon Transcribe’s text was missing. Try adding the recording again.')
    return { ok: true, kept: false }
  }
  const utterances = transcribeToUtterances(output)
  const lastOffset = utterances.at(-1)?.offsetSec ?? 0
  const startedAt = m.started_at ?? new Date(Date.parse(m.created_at) - lastOffset * 1000).toISOString()
  const messages = transcriptToMessages(utterances, startedAt)
  if (!messages.length) {
    await db.from('meeting').update({ status: 'done', status_detail: 'Nobody could be heard in the recording' }).eq('id', m.id)
    await deleteProviderMedia(m)
    return { ok: true, kept: false }
  }
  const problem = transcriptTooLong(messages) ?? (await pastRetention(m.org_id, messages.at(-1)!.sent_at))
  if (problem) {
    await failRecording(m, problem)
    return { ok: true, kept: false }
  }

  const conversationId = await keepAddedTranscript(m, messages)
  await db.from('meeting').update({
    conversation_id: conversationId, status: 'done', status_detail: null, started_at: messages[0]!.sent_at, ended_at: messages.at(-1)!.sent_at,
  }).eq('id', m.id)
  await db.from('audit_event').insert({
    org_id: m.org_id, actor_user_id: null, actor_label: 'Sopee', action: 'meeting.transcribed',
    target_type: 'meeting', target_id: m.id, target_label: meetingName(m), detail: { lines: messages.length, from: 'recording' },
  })
  // Sopee has the text now; the recording and Transcribe's output aren't needed
  await deleteProviderMedia(m).catch((e) => console.warn('[meetings] recording not deleted; the retention run retries it', m.id, e instanceof Error ? e.message : e))
  return { ok: true, kept: true, lines: messages.length }
})
