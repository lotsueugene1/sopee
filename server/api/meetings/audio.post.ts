import { z } from 'zod'
import { AUDIO_MAX_BYTES, audioFormat, meetingName, recordingKey } from '#shared/meetings'

const Body = z.object({
  orgId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(255),
  type: z.string().max(100).default(''),
  bytes: z.number().int().positive(),
  title: z.string().trim().max(140).optional(),
  platform: z.enum(['zoom', 'google_meet', 'teams', 'other']).default('other'),
  /** When the meeting began; without it, the recording is taken to have ended as it was uploaded */
  startedAt: z.iso.datetime({ offset: true }).optional(),
  // The person adding it confirms everyone in the meeting knew it was being recorded
  consent: z.literal(true, { error: 'Confirm that everyone in the meeting knew it was being recorded' }),
})

/**
 * Starts adding a meeting recording: keeps the meeting, waiting for its transcript, and returns
 * the form the browser posts the file to, straight into the recordings bucket. The bucket starts
 * the transcription workflow when it arrives (server/utils/recordings.ts).
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')
  if (!recordingsConfigured()) throw createError({ statusCode: 503, statusMessage: 'This Sopee isn’t set up to transcribe recordings' })
  const format = audioFormat(b.fileName, b.type)
  if (!format) throw createError({ statusCode: 400, statusMessage: 'Sopee can transcribe MP3, M4A, MP4, WAV, FLAC, OGG, WebM and AMR recordings' })
  if (b.bytes > AUDIO_MAX_BYTES) throw createError({ statusCode: 413, statusMessage: `That recording is larger than ${AUDIO_MAX_BYTES / 1024 / 1024} MB. Save it as an MP3 or M4A, or split it into parts.` })
  if (b.startedAt && Date.parse(b.startedAt) > Date.now() + 5 * 60_000) throw createError({ statusCode: 400, statusMessage: 'That meeting hasn’t happened yet' })
  await limitAdded(who.userId)

  const db = admin()
  const title = b.title || ''
  const id = crypto.randomUUID()
  const { error } = await db.from('meeting').insert({
    id, org_id: b.orgId, url: null, platform: b.platform, title, status: 'processing', status_detail: 'Uploading the recording',
    requested_by: who.userId, provider: 'upload', external_id: recordingKey(id, format),
    consent_attested_at: new Date().toISOString(), started_at: b.startedAt ?? null,
  })
  if (error) throw createError({ statusCode: 500, statusMessage: 'Could not save the meeting' })

  try {
    const form = await recordingUploadForm(id, format)
    await auditAs(who, b.orgId, 'meeting.recording_added', { type: 'meeting', id, label: meetingName({ title, platform: b.platform }) }, { bytes: b.bytes, format, platform: b.platform, consent_confirmed: true })
    return { id, upload: form }
  } catch (e) {
    console.error('[meetings] recording upload form failed', e instanceof Error ? e.message : e)
    await db.from('meeting').delete().eq('id', id)
    throw createError({ statusCode: 500, statusMessage: 'Could not start the upload' })
  }
})
