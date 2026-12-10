import { providerById } from '#shared/integrations'

/** Disconnects: revokes the token where the provider supports it, then deletes the connection and its channels. */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  const { orgId } = await readBody<{ orgId?: string }>(event)
  const who = await member(event, orgId, 'admin')
  const db = admin()
  const { data: integ } = await db.from('integration').select('id, integration_credential(access_token)').eq('org_id', orgId!).eq('provider', provider).maybeSingle()
  if (!integ) return { disconnected: true }
  const token = (integ as any).integration_credential?.access_token as string | undefined
  if (token) await OAUTH[provider]?.revoke?.(token).catch((e) => console.warn('[integrations] revoke failed', provider, e.message))
  const { error } = await db.from('integration').delete().eq('id', integ.id)
  if (error) throw createError({ statusCode: 500, statusMessage: 'Could not disconnect' })
  await auditAs(who, orgId!, 'integration.disconnected', { type: 'integration', id: provider, label: providerById(provider)!.name })
  return { disconnected: true }
})
