import { z } from 'zod'
import { NOTETAKER_NAME, PLATFORM_LABEL, isLive, meetingPlatform, notetakerAnnouncement } from '#shared/meetings'

const Body = z.object({
  orgId: z.string().uuid(),
  url: z.string().trim().min(1, 'Paste the meeting link').max(2048),
  title: z.string().trim().max(140).optional(),
  // The requester confirms everyone in the meeting has been told it will be recorded
  consent: z.literal(true, { error: 'Confirm that everyone in the meeting knows it will be recorded' }),
})

/**
 * Sends the notetaker to a meeting. It joins named "Sopee Notetaker (recording)", shows a
 * Recording notice as its video, posts in the chat that it is recording and how to make it stop,
 * and leaves (discarding the recording) if anyone types "stop recording". Its status arrives
 * later through /api/webhooks/meetings/:provider.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')

  const platform = meetingPlatform(b.url)
  if (!platform) throw createError({ statusCode: 400, statusMessage: 'Paste a Zoom, Google Meet or Microsoft Teams meeting link' })
  const provider = meetingProvider()
  const missing = provider.missingConfig()
  if (missing.length) {
    console.info(`[meetings] ${provider.id} unavailable: set ${missing.join(', ')}`)
    throw createError({ statusCode: 412, statusMessage: 'The meeting notetaker isn’t available on Sopee yet' })
  }

  const db = admin()
  const [{ data: integration }, { data: org }, { data: open }] = await Promise.all([
    db.from('integration').select('status').eq('org_id', b.orgId).eq('provider', 'notetaker').maybeSingle(),
    db.from('organization').select('name, handles_phi').eq('id', b.orgId).single(),
    db.from('meeting').select('id, status').eq('org_id', b.orgId).eq('url', b.url),
  ])
  const isAdmin = who.role === 'owner' || who.role === 'admin'
  if (integration?.status !== 'connected') {
    throw createError({ statusCode: 409, statusMessage: isAdmin ? 'Switch on the meeting notetaker in Integrations first' : 'An admin needs to switch on the meeting notetaker in Integrations first' })
  }
  if (org?.handles_phi && !provider.coveredByBaa()) {
    console.info(`[meetings] ${provider.id} blocked for a PHI workspace: no BAA declared (see .dev/integrations-setup.md)`)
    throw createError({ statusCode: 412, statusMessage: 'This workspace handles protected health information, and Sopee’s recording service isn’t covered by a business associate agreement yet' })
  }
  if ((open ?? []).some((m) => isLive(m.status))) throw createError({ statusCode: 409, statusMessage: 'The notetaker is already in that meeting' })

  const title = b.title || ''
  const { data: meeting, error } = await db.from('meeting').insert({
    org_id: b.orgId, url: b.url, platform, title, status: 'requested', requested_by: who.userId,
    provider: provider.id, consent_attested_at: new Date().toISOString(),
  }).select('id').single()
  if (error || !meeting) throw createError({ statusCode: 500, statusMessage: 'Could not save the meeting' })
  const label = title || `${PLATFORM_LABEL[platform]} meeting`
  const audit = { type: 'meeting', id: meeting.id, label }

  try {
    const { externalId } = await provider.join({
      meetingUrl: b.url, meetingId: meeting.id, orgId: b.orgId,
      botName: NOTETAKER_NAME, announcement: notetakerAnnouncement(org?.name ?? ''),
      eventsUrl: `${appOrigin(event)}/api/webhooks/meetings/${provider.id}`,
      retentionHours: providerRetentionHours(!!org?.handles_phi),
    })
    await db.from('meeting').update({ external_id: externalId, status: 'joining', status_detail: null }).eq('id', meeting.id)
  } catch (e) {
    const detail = provider.describeError(e)
    console.warn('[meetings] join failed', e instanceof Error ? e.message : e, (e as { body?: string })?.body ?? '')
    await db.from('meeting').update({ status: 'failed', status_detail: detail }).eq('id', meeting.id)
    await auditAs(who, b.orgId, 'meeting.requested', audit, { platform, consent_confirmed: true, failed: detail })
    throw createError({ statusCode: 502, statusMessage: detail })
  }
  await auditAs(who, b.orgId, 'meeting.requested', audit, { platform, consent_confirmed: true })
  runRetentionSoon()
  return { id: meeting.id }
})
