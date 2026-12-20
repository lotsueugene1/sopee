import { z } from 'zod'
import { meetingName, parseTranscript, transcriptToMessages, transcriptTooLong } from '#shared/meetings'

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
  await limitAdded(who.userId)

  const utterances = parseTranscript(b.text)
  if (!utterances.length) throw createError({ statusCode: 400, statusMessage: 'Sopee couldn’t tell who said what. Each turn needs the speaker’s name before it, like “Maria: …”' })
  const now = Date.now()
  const lastOffset = utterances.at(-1)!.offsetSec ?? 0
  const startedAt = b.startedAt ? Date.parse(b.startedAt) : now - lastOffset * 1000
  if (startedAt > now + 5 * 60_000) throw createError({ statusCode: 400, statusMessage: 'That meeting hasn’t happened yet' })
  const messages = transcriptToMessages(utterances, new Date(startedAt).toISOString())
  const tooLong = transcriptTooLong(messages)
  if (tooLong) throw createError({ statusCode: 413, statusMessage: tooLong })

  const late = await pastRetention(b.orgId, messages.at(-1)!.sent_at)
  if (late) throw createError({ statusCode: 400, statusMessage: late })

  const title = b.title || ''
  const label = meetingName({ title, platform: b.platform })
  const { data: meeting, error } = await db.from('meeting').insert({
    org_id: b.orgId, url: null, platform: b.platform, title, status: 'done', requested_by: who.userId,
    provider: 'upload', consent_attested_at: new Date(now).toISOString(),
    started_at: messages[0]!.sent_at, ended_at: messages.at(-1)!.sent_at,
  }).select('id').single()
  if (error || !meeting) throw createError({ statusCode: 500, statusMessage: 'Could not save the meeting' })

  try {
    await keepAddedTranscript({ id: meeting.id, org_id: b.orgId, title, platform: b.platform }, messages)
  } catch (e) {
    console.error('[meetings] transcript not added', e instanceof Error ? e.message : e)
    await db.from('meeting').delete().eq('id', meeting.id)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the transcript' })
  }

  const speakers = new Set(messages.map((m) => m.author_name)).size
  await auditAs(who, b.orgId, 'meeting.transcript_added', { type: 'meeting', id: meeting.id, label }, { lines: messages.length, speakers, platform: b.platform, consent_confirmed: true })
  return { id: meeting.id }
})
