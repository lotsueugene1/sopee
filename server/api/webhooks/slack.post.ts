import { ingestSlackEvent, verifySlackRequest, type SlackEnvelope } from '../../services/conversations/slack'

/**
 * Slack's Events API. Every request is checked against the app's signing secret (unsigned,
 * stale or replayed requests are refused), each event is applied once, and only the event's
 * type is kept for de-duplication: never message text. Slack wants an answer within three
 * seconds, so reading for decisions is queued, not done here.
 */
export default defineEventHandler(async (event) => {
  const secret = process.env.SLACK_SIGNING_SECRET ?? ''
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Slack events are not configured' })
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  const ok = verifySlackRequest(secret, getHeader(event, 'x-slack-request-timestamp'), getHeader(event, 'x-slack-signature'), raw)
  if (!ok) throw createError({ statusCode: 401, statusMessage: 'Invalid signature' })

  let body: SlackEnvelope & { challenge?: string }
  try {
    body = JSON.parse(raw)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' })
  }
  if (body.type === 'url_verification') return { challenge: String(body.challenge ?? '') }
  if (body.type !== 'event_callback' || !body.event_id) return { ok: true }

  const db = admin()
  const kind = [body.event?.type, (body.event as any)?.subtype].filter(Boolean).join(':').slice(0, 60)
  const { error: seen } = await db.from('webhook_event').insert({ provider: 'slack', event_id: String(body.event_id).slice(0, 100), payload: { kind } })
  if (seen?.code === '23505') return { ok: true, duplicate: true }

  try {
    return { ok: true, ...(await ingestSlackEvent(body)) }
  } catch (e) {
    // Forget the event so Slack's retry is processed instead of skipped as a duplicate
    await db.from('webhook_event').delete().eq('provider', 'slack').eq('event_id', String(body.event_id).slice(0, 100))
    console.error('[slack webhook]', kind, (e as Error)?.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not process the event' })
  }
})
