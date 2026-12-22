import { providerById } from '#shared/integrations'

/**
 * Begins connecting a provider. OAuth providers get back the provider's consent URL (the
 * browser goes there next); the meeting notetaker, which uses this deployment's API key,
 * is switched on for the workspace right away.
 */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  const { orgId } = await readBody<{ orgId?: string }>(event)
  const who = await member(event, orgId, 'admin')
  await assertIntegrationsUnlocked(orgId!)
  const missing = missingVars(provider)
  if (missing.length) {
    console.info(`[integrations] ${provider} unavailable: set ${missing.join(', ')}`)
    throw createError({ statusCode: 412, statusMessage: `${providerById(provider)!.name} isn’t available on Sopee yet` })
  }

  if (providerById(provider)!.auth === 'built_in') {
    const { error } = await admin().from('integration').upsert(
      { org_id: orgId!, provider, status: 'connected', account_label: meetingProvider().label, connected_by: who.userId, connected_at: new Date().toISOString(), last_error: null },
      { onConflict: 'org_id,provider' },
    )
    if (error) throw createError({ statusCode: 500, statusMessage: 'Could not switch on the notetaker' })
    await auditAs(who, orgId!, 'integration.connected', { type: 'integration', id: provider, label: providerById(provider)!.name })
    return { connected: true }
  }
  return { url: authorizeUrl(event, provider, issueState(event, { p: provider, o: orgId!, u: who.userId })) }
})
