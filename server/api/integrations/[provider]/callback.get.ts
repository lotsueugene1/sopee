import { providerById } from '#shared/integrations'

/**
 * Where the provider sends the browser back. Verifies the signed state (and that this browser
 * started the flow), swaps the code for tokens, stores them where only server code can read
 * them, and returns to the integration's page.
 */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  const q = getQuery(event)
  const back = (params: Record<string, string>) => sendRedirect(event, `/integrations/${provider}?${new URLSearchParams(params)}`, 302)

  if (q.error) return back({ error: q.error === 'access_denied' ? 'denied' : 'failed' })
  let state
  try {
    state = readState(event, q.state)
  } catch {
    return back({ error: 'expired' })
  }
  if (state.p !== provider || typeof q.code !== 'string') return back({ error: 'failed' })

  const db = admin()
  // The person who started must still be an admin of that workspace
  const { data: m } = await db.from('org_member').select('role, display_name').eq('org_id', state.o).eq('user_id', state.u).maybeSingle()
  if (!m || (m.role !== 'owner' && m.role !== 'admin')) return back({ error: 'forbidden' })
  try {
    await assertIntegrationsUnlocked(state.o)
  } catch {
    return back({ error: 'locked' })
  }

  try {
    const tokens = await exchangeCode(event, provider, q.code)
    const account = await OAUTH[provider]!.account(tokens)
    const now = new Date().toISOString()
    const { data: integ, error } = await db.from('integration').upsert(
      { org_id: state.o, provider, status: 'connected', account_label: account.label, external_account_id: account.externalId, connected_by: state.u, connected_at: now, last_error: null },
      { onConflict: 'org_id,provider' },
    ).select('id').single()
    if (error || !integ) throw new Error(`store integration: ${error?.message}`)
    const { error: credError } = await db.from('integration_credential').upsert({
      integration_id: integ.id, org_id: state.o, access_token: tokens.access_token, refresh_token: tokens.refresh_token ?? null,
      expires_at: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null,
      scopes: tokens.scope ? tokens.scope.split(/[ ,]+/).filter(Boolean) : [], extra: (account.extra ?? {}) as any, updated_at: now,
    }, { onConflict: 'integration_id' })
    if (credError) throw new Error(`store credential: ${credError.message}`)
    await auditAs({ userId: state.u, name: m.display_name }, state.o, 'integration.connected', { type: 'integration', id: provider, label: providerById(provider)!.name }, { account: account.label })
    return back({ connected: '1' })
  } catch (e) {
    console.warn('[integrations] connect failed', provider, (e as Error).message)
    return back({ error: 'failed' })
  }
})
