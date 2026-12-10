/**
 * Deletes a meeting's transcript from Sopee, and whatever the recording provider still holds.
 * Admins only. Decisions and SOP changes made from it are kept; their quoted lines go.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const { orgId } = await readBody<{ orgId?: string }>(event)
  const who = await member(event, orgId, 'admin')
  const { data: m } = await admin().from('meeting').select('*').eq('id', id).maybeSingle()
  if (!m || m.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That meeting no longer exists' })
  if (m.transcript_deleted_at) return { ok: true }
  if (!m.conversation_id && ['requested', 'joining', 'waiting_room', 'recording', 'processing'].includes(m.status)) {
    throw createError({ statusCode: 409, statusMessage: 'Remove the notetaker and discard the recording instead' })
  }
  try {
    await deleteMeetingTranscript(m, `Deleted by ${who.name || 'an admin'}`)
  } catch (e) {
    console.error('[meetings] transcript delete failed', e)
    throw createError({ statusCode: 500, statusMessage: 'Could not delete the transcript' })
  }
  await auditAs(who, orgId!, 'meeting.transcript_deleted', { type: 'meeting', id: m.id, label: m.title || 'Meeting' })
  return { ok: true }
})
