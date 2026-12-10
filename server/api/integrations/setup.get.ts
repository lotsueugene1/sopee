import { PROVIDERS } from '#shared/integrations'

/**
 * Which providers this Sopee deployment offers. Customers only learn yes or no; which
 * credentials are missing is operator detail, so it goes to the server log instead.
 */
export default defineEventHandler(async (event) => {
  await member(event, getQuery(event).orgId)
  return Object.fromEntries(PROVIDERS.map((p) => {
    const missing = missingVars(p.id)
    if (missing.length) console.info(`[integrations] ${p.id} unavailable: set ${missing.join(', ')} (see .dev/integrations-setup.md)`)
    // For the notetaker, also whether a BAA covers its recording service (PHI workspaces need one)
    return [p.id, p.id === 'notetaker' ? { available: missing.length === 0, baa: meetingProvider().coveredByBaa() } : { available: missing.length === 0 }]
  }))
})
