/**
 * Refreshes the list of channels Sopee could monitor, from Slack or Teams. New channels arrive
 * switched off, so nothing is read until an admin turns a channel on.
 */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  if (provider !== 'slack' && provider !== 'teams') throw createError({ statusCode: 400, statusMessage: 'Only Slack and Teams have channels' })
  const { orgId } = await readBody<{ orgId?: string }>(event)
  await member(event, orgId, 'admin')
  const { integrationId, token } = await accessToken(orgId!, provider)

  const found: { external_id: string; name: string }[] = []
  try {
    if (provider === 'slack') {
      let cursor = ''
      do {
        const u = new URL('https://slack.com/api/conversations.list')
        u.search = new URLSearchParams({ types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200', ...(cursor ? { cursor } : {}) }).toString()
        const r = await (await fetch(u, { headers: { authorization: `Bearer ${token}` } })).json() as any
        if (!r.ok) throw new Error(r.error)
        for (const c of r.channels ?? []) found.push({ external_id: c.id, name: c.name })
        cursor = r.response_metadata?.next_cursor ?? ''
      } while (cursor && found.length < 2000)
    } else {
      const graph = async (path: string) => {
        const r = await fetch(`https://graph.microsoft.com/v1.0${path}`, { headers: { authorization: `Bearer ${token}` } })
        if (!r.ok) throw new Error(`graph ${r.status}`)
        return r.json() as Promise<any>
      }
      const teams = (await graph('/me/joinedTeams?$select=id,displayName')).value ?? []
      for (const t of teams.slice(0, 50)) {
        const channels = (await graph(`/teams/${t.id}/channels?$select=id,displayName`)).value ?? []
        for (const c of channels) found.push({ external_id: `${t.id}:${c.id}`, name: `${t.displayName} · ${c.displayName}` })
      }
    }
  } catch (e) {
    console.warn('[integrations] channel list failed', provider, (e as Error).message)
    throw createError({ statusCode: 502, statusMessage: `Could not load channels from ${provider === 'slack' ? 'Slack' : 'Teams'}. Try again, or reconnect.` })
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
