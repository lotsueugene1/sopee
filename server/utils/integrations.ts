import { isProvider, providerById, type IntegrationProvider } from '#shared/integrations'
import type { H3Event } from 'h3'
import { OAUTH, refreshTokens } from './oauth'
import { SourceError } from '../doc-sources/fetch'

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

/** Slack messages are kept in Sopee, so removing Sopee from Slack deletes what it kept */
export async function deleteKeptMessages(orgId: string, provider: IntegrationProvider, reason: 'disconnected' | 'removed'): Promise<number> {
  if (provider !== 'slack') return 0
  const name = providerById(provider)!.name
  const note = reason === 'disconnected' ? `Deleted when ${name} was disconnected` : `Deleted when Sopee was removed from ${name}`
  const { data, error } = await admin().rpc('delete_provider_messages', { p_org: orgId, p_source: provider, p_label: name, p_note: note, p_reason: reason })
  if (error) throw new Error(`deleting kept messages failed: ${error.code} ${error.message}`)
  return data ?? 0
}

/** What to tell someone when a connected app wouldn't hand over a document; a revoked token marks the connection for reconnecting */
export async function sourceProblem(e: unknown, integrationId: string, name: string) {
  if ((e as { statusCode?: number })?.statusCode) return e
  if (!(e instanceof SourceError)) {
    console.warn('[integrations] import failed', name, e instanceof Error ? e.message : e)
    return createError({ statusCode: 502, statusMessage: `${name} didn’t answer. Try again in a moment.` })
  }
  if (e.kind === 'revoked') {
    await admin().from('integration').update({ status: 'reconnect', last_error: 'Access was revoked or expired' }).eq('id', integrationId)
    return createError({ statusCode: 409, statusMessage: `Sopee’s access to ${name} was revoked or expired. An admin needs to reconnect it.` })
  }
  if (e.kind === 'not_found') return createError({ statusCode: 404, statusMessage: `That document isn’t in ${name}, or the connected account can’t open it` })
  if (e.kind === 'too_large') return createError({ statusCode: 413, statusMessage: 'That document is too large to import' })
  console.warn('[integrations] import failed', name, e.message)
  return createError({ statusCode: 502, statusMessage: `${name} didn’t answer. Try again in a moment.` })
}
