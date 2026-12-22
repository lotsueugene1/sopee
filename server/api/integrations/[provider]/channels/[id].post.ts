import { isUuid } from '#shared/utils/ids'

/** Turns reading one channel on or off (owners and admins) */
export default defineEventHandler(async (event) => {
  const provider = getRouterParam(event, 'provider') ?? ''
  const id = getRouterParam(event, 'id') ?? ''
  const { orgId, enabled } = await readBody<{ orgId?: string; enabled?: unknown }>(event)
  if (!isUuid(id) || typeof enabled !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const who = await member(event, orgId, 'admin')
  await assertIntegrationsUnlocked(orgId!)
  const { data, error } = await admin().from('monitored_channel').update({ enabled }).eq('id', id).eq('org_id', orgId!).eq('provider', provider).select('id, name').maybeSingle()
  if (error) {
    console.warn('[channels] update failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not update the channel' })
  }
  if (!data) throw createError({ statusCode: 404, statusMessage: 'That channel is no longer listed' })
  await auditAs(who, orgId!, enabled ? 'channel.enabled' : 'channel.disabled', { type: 'channel', id: data.id, label: `#${data.name}` }, { provider })
  return { ok: true }
})
