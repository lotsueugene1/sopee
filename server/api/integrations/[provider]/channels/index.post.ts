/**
 * Refreshes the list of Slack channels Sopee could monitor. New channels arrive
 * switched off, so nothing is read until an admin turns a channel on.
 */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  if (provider !== 'slack') throw createError({ statusCode: 400, statusMessage: 'Only Slack has channels' })
  const { orgId } = await readBody<{ orgId?: string }>(event)
  await member(event, orgId, 'admin')
  await assertIntegrationsUnlocked(orgId!)
  const { integrationId, token } = await accessToken(orgId!, provider)

  const found: { external_id: string; name: string }[] = []
  try {
    let cursor = ''
    do {
      const u = new URL('https://slack.com/api/conversations.list')
      u.search = new URLSearchParams({ types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200', ...(cursor ? { cursor } : {}) }).toString()
      const r = await (await fetch(u, { headers: { authorization: `Bearer ${token}` } })).json() as any
      if (!r.ok) throw new Error(r.error)
      for (const c of r.channels ?? []) found.push({ external_id: c.id, name: c.name })
      cursor = r.response_metadata?.next_cursor ?? ''
    } while (cursor && found.length < 2000)
  } catch (e) {
    console.warn('[integrations] channel list failed', provider, (e as Error).message)
    throw createError({ statusCode: 502, statusMessage: 'Could not load channels from Slack. Try again, or reconnect.' })
  }

  const db = admin()
  const { data: existing } = await db.from('monitored_channel').select('external_id, enabled').eq('org_id', orgId!).eq('provider', provider)
  const enabled = new Map((existing ?? []).map((c) => [c.external_id, c.enabled]))
  if (found.length) {
    const { error } = await db.from('monitored_channel').upsert(
      found.map((c) => ({ org_id: orgId!, integration_id: integrationId, provider, external_id: c.external_id, name: c.name, enabled: enabled.get(c.external_id) ?? false })),
      { onConflict: 'org_id,provider,external_id' },
    )
    if (error) throw createError({ statusCode: 500, statusMessage: 'Could not save the channel list' })
  }
  await db.from('integration').update({ last_synced_at: new Date().toISOString(), status: 'connected', last_error: null }).eq('id', integrationId)
  return { count: found.length, added: found.filter((c) => !enabled.has(c.external_id)).length }
})
