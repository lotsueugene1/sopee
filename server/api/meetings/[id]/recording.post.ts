import { z } from 'zod'
import { recordingOf } from '#shared/meetings'

const Body = z.object({ orgId: z.string().uuid(), action: z.enum(['uploaded', 'cancel']) })

/**
 * The browser's word on a recording it was uploading: "uploaded" once the bucket has it (the
 * meeting then waits for Amazon Transcribe), or "cancel" when the upload failed or was stopped,
 * which forgets the meeting and anything that reached the bucket. The person who added it, or an admin.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { orgId, action } = parsed.data
  const who = await member(event, orgId, 'editor')
  const db = admin()
  const { data: m } = await db.from('meeting').select('*').eq('id', id).maybeSingle()
  if (!m || m.org_id !== orgId || m.provider !== 'upload' || !m.external_id) throw createError({ statusCode: 404, statusMessage: 'That recording no longer exists' })
  if (m.requested_by !== who.userId && who.role !== 'admin') throw createError({ statusCode: 403, statusMessage: 'Only the person who added it, or an admin, can do that' })
  if (m.status !== 'processing' || m.conversation_id) throw createError({ statusCode: 409, statusMessage: 'That recording has already been transcribed' })
  if (!recordingsConfigured()) throw createError({ statusCode: 503, statusMessage: 'This Sopee isn’t set up to transcribe recordings' })
  const format = recordingOf(m.external_id)?.format
  if (!format) throw createError({ statusCode: 404, statusMessage: 'That recording no longer exists' })

  if (action === 'uploaded') {
    if (!(await recordingUploaded(m.id, format))) throw createError({ statusCode: 409, statusMessage: 'The recording hasn’t arrived. Try adding it again.' })
    await db.from('meeting').update({ status_detail: 'Transcribing the recording' }).eq('id', m.id).eq('status', 'processing')
    return { ok: true }
  }
  await deleteRecording(m.id).catch((e) => console.warn('[meetings] cancelled recording not deleted; the bucket deletes it within a day', m.id, e instanceof Error ? e.message : e))
  await db.from('meeting').delete().eq('id', m.id)
  return { ok: true }
})
