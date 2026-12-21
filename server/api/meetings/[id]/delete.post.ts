import { meetingName } from '#shared/meetings'

/**
 * Deletes a meeting from Sopee altogether, so it leaves the meetings list: its transcript, whatever
 * the recording service or bucket still holds, and the meeting itself. Admins only. A meeting Sopee
 * found decisions in stays as their source: its transcript can be deleted instead.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const { orgId } = await readBody<{ orgId?: string }>(event)
  const who = await member(event, orgId, 'admin')
  const { data: m } = await admin().from('meeting').select('*').eq('id', id).maybeSingle()
  if (!m || m.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That meeting no longer exists' })
  if (['requested', 'joining', 'waiting_room', 'recording'].includes(m.status)) {
    throw createError({ statusCode: 409, statusMessage: 'Remove the notetaker and discard the recording instead' })
  }
  if (m.status === 'processing') throw createError({ statusCode: 409, statusMessage: 'Sopee is still making its transcript. Delete it once that’s done.' })
  if (await decisionsFrom(m)) {
    throw createError({ statusCode: 409, statusMessage: 'Sopee found decisions in this meeting, so it stays as where they came from. You can delete its transcript instead.' })
  }
  try {
    await deleteMeeting(m)
  } catch (e) {
    console.error('[meetings] delete failed', e)
    throw createError({ statusCode: 500, statusMessage: 'Could not delete the meeting' })
  }
  await auditAs(who, orgId!, 'meeting.deleted', { type: 'meeting', id: m.id, label: meetingName(m) })
  return { ok: true }
})
