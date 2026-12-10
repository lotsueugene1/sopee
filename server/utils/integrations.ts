import { isProvider, type IntegrationProvider } from '#shared/integrations'
import type { H3Event } from 'h3'
import { OAUTH, refreshTokens } from './oauth'

export function providerParam(event: H3Event): IntegrationProvider {
  const p = getRouterParam(event, 'provider') ?? ''
  if (!isProvider(p)) throw createError({ statusCode: 404, statusMessage: 'Unknown integration' })
  return p
}

/** A usable access token for a connected integration, refreshed first if it has expired. */
export async function accessToken(orgId: string, provider: IntegrationProvider): Promise<{ integrationId: string; token: string }> {
  const db = admin()
  const { data: integ } = await db.from('integration').select('id').eq('org_id', orgId).eq('provider', provider).maybeSingle()
  if (!integ) throw createError({ statusCode: 409, statusMessage: 'Connect this integration first' })
  const { data: cred } = await db.from('integration_credential').select('*').eq('integration_id', integ.id).maybeSingle()
  if (!cred?.access_token) throw createError({ statusCode: 409, statusMessage: 'Reconnect this integration: its access was lost' })
  const expired = cred.expires_at && Date.parse(cred.expires_at) < Date.now() + 60_000
  if (!expired) return { integrationId: integ.id, token: cred.access_token }
  if (!cred.refresh_token || !OAUTH[provider]) {
    await db.from('integration').update({ status: 'reconnect', last_error: 'Access expired' }).eq('id', integ.id)
    throw createError({ statusCode: 409, statusMessage: 'Access expired. Reconnect this integration.' })
  }
  try {
    const t = await refreshTokens(provider, cred.refresh_token)
    await db.from('integration_credential').update({
      access_token: t.access_token, refresh_token: t.refresh_token ?? cred.refresh_token,
      expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null, updated_at: new Date().toISOString(),
    }).eq('integration_id', integ.id)
    return { integrationId: integ.id, token: t.access_token }
  } catch (e) {
    console.warn('[integrations] refresh failed', provider, (e as Error).message)
    await db.from('integration').update({ status: 'reconnect', last_error: 'Access was revoked or expired' }).eq('id', integ.id)
    throw createError({ statusCode: 409, statusMessage: 'Access was revoked or expired. Reconnect this integration.' })
  }
}
