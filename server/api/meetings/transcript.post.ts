import { z } from 'zod'
import { queueDetection } from '../../services/jobs'
import { meetingName, parseTranscript, retentionLabel, transcriptToMessages, transcriptTooLong } from '#shared/meetings'

const Body = z.object({
  orgId: z.string().uuid(),
  text: z.string().max(1_000_000, 'That transcript is too large to add'),
  title: z.string().trim().max(140).optional(),
  platform: z.enum(['zoom', 'google_meet', 'teams', 'other']).default('other'),
  /** When the meeting began; without it, the last turn is taken to have been just now */
  startedAt: z.iso.datetime({ offset: true }).optional(),
  // The person adding it confirms everyone in the meeting knew it was being recorded
  consent: z.literal(true, { error: 'Confirm that everyone in the meeting knew it was being recorded' }),
})

/** Each one is read by the model, so one person adds at most this many an hour */
const HOURLY_LIMIT = 10

/**
 * Adds a transcript someone saved from their meeting app (uploaded or pasted). It is kept like one
 * the notetaker recorded: a meeting with a "meeting" conversation, under the workspace's retention
 * policy, and decision detection is queued for it.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')
  const db = admin()
  const { count } = await db.from('meeting').select('id', { count: 'exact', head: true })
    .eq('requested_by', who.userId).eq('provider', 'upload').gte('created_at', new Date(Date.now() - 3600_000).toISOString())
  if ((count ?? 0) >= HOURLY_LIMIT) throw createError({ statusCode: 429, statusMessage: 'You’ve added a lot of transcripts in the last hour. Try again a little later.' })

  const utterances = parseTranscript(b.text)
  if (!utterances.length) throw createError({ statusCode: 400, statusMessage: 'Sopee couldn’t tell who said what. Each turn needs the speaker’s name before it, like “Maria: …”' })
  const now = Date.now()
  const lastOffset = utterances.at(-1)!.offsetSec ?? 0
  const startedAt = b.startedAt ? Date.parse(b.startedAt) : now - lastOffset * 1000
  if (startedAt > now + 5 * 60_000) throw createError({ statusCode: 400, statusMessage: 'That meeting hasn’t happened yet' })
  const messages = transcriptToMessages(utterances, new Date(startedAt).toISOString())
  const tooLong = transcriptTooLong(messages)
  if (tooLong) throw createError({ statusCode: 413, statusMessage: tooLong })

  const { data: org } = await db.from('organization').select('meeting_retention_days').eq('id', b.orgId).single()
  const days = org?.meeting_retention_days
  if (days != null && Date.parse(messages.at(-1)!.sent_at) + days * 86_400_000 <= now) {
    throw createError({ statusCode: 400, statusMessage: `This workspace keeps meeting transcripts for ${retentionLabel(days).toLowerCase()}, so one from then would be deleted as soon as it was added` })
  }

  const title = b.title || ''
  const label = meetingName({ title, platform: b.platform })
  const { data: meeting, error } = await db.from('meeting').insert({
    org_id: b.orgId, url: null, platform: b.platform, title, status: 'done', requested_by: who.userId,
    provider: 'upload', consent_attested_at: new Date(now).toISOString(),
    started_at: messages[0]!.sent_at, ended_at: messages.at(-1)!.sent_at,
  }).select('id').single()
  if (error || !meeting) throw createError({ statusCode: 500, statusMessage: 'Could not save the meeting' })

  let conversationId: string | null = null
  try {
    const { data: conv, error: convError } = await db.from('conversation').insert({
      org_id: b.orgId, source: 'meeting', channel: label, title, external_id: `upload:${meeting.id}`, started_at: messages[0]!.sent_at,
    }).select('id').single()
    if (convError || !conv) throw new Error(`conversation insert failed: ${convError?.code} ${convError?.message}`)
    conversationId = conv.id
    for (let i = 0; i < messages.length; i += 500) {
      const { error: msgError } = await db.from('message').insert(messages.slice(i, i + 500).map((m) => ({ ...m, org_id: b.orgId, conversation_id: conv.id })))
      if (msgError) throw new Error(`message insert failed: ${msgError.code} ${msgError.message}`)
    }
    const { error: linkError } = await db.from('meeting').update({ conversation_id: conv.id }).eq('id', meeting.id)
    if (linkError) throw new Error(`meeting update failed: ${linkError.code} ${linkError.message}`)
  } catch (e) {
    console.error('[meetings] transcript not added', e instanceof Error ? e.message : e)
    if (conversationId) await db.from('conversation').delete().eq('id', conversationId)
    await db.from('meeting').delete().eq('id', meeting.id)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the transcript' })
  }

  await queueDetection(b.orgId, conversationId)
  const speakers = new Set(messages.map((m) => m.author_name)).size
  await auditAs(who, b.orgId, 'meeting.transcript_added', { type: 'meeting', id: meeting.id, label }, { lines: messages.length, speakers, platform: b.platform, consent_confirmed: true })
  return { id: meeting.id }
})
