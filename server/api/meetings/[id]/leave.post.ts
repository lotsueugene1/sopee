import { isLive, stillLeaving } from '#shared/meetings'

/**
 * Takes the notetaker out of a meeting. What it recorded until then is still transcribed,
 * unless `discard` is set: then the recording is thrown away and nothing is kept.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const { orgId, discard } = await readBody<{ orgId?: string; discard?: boolean }>(event)
  const who = await member(event, orgId, 'editor')
  const db = admin()
  const { data: m } = await db.from('meeting').select('*').eq('id', id).maybeSingle()
  if (!m || m.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That meeting no longer exists' })
  if (!isLive(m.status) && !stillLeaving(m)) throw createError({ statusCode: 409, statusMessage: 'The notetaker isn’t in that meeting' })
  const by = who.name || 'a member'

  try {
    if (discard || stillLeaving(m)) {
      await discardMeeting(m, m.status_detail && stillLeaving(m) ? m.status_detail : `Removed by ${by}. The recording was discarded.`)
    } else {
      if (m.external_id) await meetingProvider(m.provider).leave(m.external_id)
      await db.from('meeting').update({ status: 'left', status_detail: `Removed by ${by}`, ended_at: new Date().toISOString() }).eq('id', m.id)
    }
  } catch (e) {
    console.warn('[meetings] leave failed', e instanceof Error ? e.message : e)
    throw createError({ statusCode: 502, statusMessage: 'Could not reach the notetaker. Try again.' })
  }
  await auditAs(who, orgId!, 'meeting.left', { type: 'meeting', id: m.id, label: m.title || 'Meeting' }, discard ? { discarded: true } : {})
  return { ok: true }
})
