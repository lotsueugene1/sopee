import { NOTETAKER_NAME, NOTETAKER_STOPPING, isLive, isStopRequest, stillLeaving } from '#shared/meetings'

const TERMINAL = new Set(['done', 'failed', 'cancelled'])

/**
 * Status, transcript and chat events from a meeting recording provider. The provider's adapter
 * verifies the signature (anything unsigned, stale or replayed is refused) and translates the
 * event; the meeting is found by the provider's own id for its bot. Only the event's id and
 * kind are kept for de-duplication: never transcript or chat text.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'provider') ?? ''
  if (!isMeetingProvider(id)) throw createError({ statusCode: 404, statusMessage: 'Unknown provider' })
  const provider = meetingProvider(id)
  if (provider.missingConfig().length) throw createError({ statusCode: 503, statusMessage: 'Meeting webhooks are not configured' })
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  const verified = provider.verifyWebhook(event, raw)
  if (!verified) throw createError({ statusCode: 401, statusMessage: 'Invalid signature' })

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' })
  }
  const ev = provider.parseWebhook(body)
  if (ev.kind === 'ignored') return { ok: true, ignored: ev.reason }

  const db = admin()
  const { error: seen } = await db.from('webhook_event').insert({ provider: `meeting:${id}`, event_id: verified.id, payload: { kind: ev.kind } })
  if (seen?.code === '23505') return { ok: true, duplicate: true }

  const { data: m } = await db.from('meeting').select('*').eq('provider', id).eq('external_id', ev.externalId).maybeSingle()
  if (!m) return { ok: true, ignored: 'unknown bot' }

  try {
    switch (ev.kind) {
      case 'chat': {
        const own = ev.from === NOTETAKER_NAME || ev.text.startsWith('Hi, I’m Sopee Notetaker') || ev.text === NOTETAKER_STOPPING
        if (own || !(isLive(m.status) || stillLeaving(m)) || !isStopRequest(ev.text)) break
        // Anyone in the meeting can withdraw consent: say so, leave, and keep nothing
        await provider.say(ev.externalId, NOTETAKER_STOPPING).catch(() => {})
        const by = ev.from.trim().slice(0, 80)
        await discardMeeting(m, `Stopped from the meeting chat${by ? ` by ${by}` : ''}. Nothing was kept.`)
        await db.from('audit_event').insert({
          org_id: m.org_id, actor_user_id: null, actor_label: 'Sopee', action: 'meeting.stopped',
          target_type: 'meeting', target_id: m.id, target_label: m.title || 'Meeting', detail: by ? { by } : {},
        })
        break
      }
      case 'finished':
      case 'transcript_ready':
        await importMeetingTranscript(m.id)
        break
      case 'transcript_failed':
        if (!TERMINAL.has(m.status)) await db.from('meeting').update({ status: 'done', status_detail: ev.detail }).eq('id', m.id)
        break
      case 'status': {
        if (TERMINAL.has(m.status)) break
        let status = ev.status
        // A member removed it: keep "left" until the transcript arrives
        if (m.status === 'left' && status && status !== 'processing' && status !== 'failed') status = undefined
        const patch = {
          ...(status ? { status } : {}),
          ...(ev.detail !== undefined ? { status_detail: ev.detail } : {}),
          ...(ev.recordingStarted && !m.started_at ? { started_at: ev.at } : {}),
          ...(ev.callEnded ? { ended_at: ev.at } : {}),
        }
        if (Object.keys(patch).length) await db.from('meeting').update(patch).eq('id', m.id)
        break
      }
    }
  } catch (e) {
    // Forget the event so the provider's retry is processed instead of skipped as a duplicate
    await db.from('webhook_event').delete().eq('provider', `meeting:${id}`).eq('event_id', verified.id)
    console.error('[meeting webhook]', id, ev.kind, e)
    throw createError({ statusCode: 500, statusMessage: 'Could not process the event' })
  }
  runRetentionSoon()
  return { ok: true }
})
