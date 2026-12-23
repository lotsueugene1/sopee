import { z } from 'zod'

const Body = z.object({ orgId: z.string().uuid() })

/**
 * Start over: swaps the visitor's private demo copy for a fresh copy of the demo workspace and
 * answers with the new one's id. Only the guest a copy was made for can start it over.
 */
export default defineEventHandler(async (event) => {
  if (!demoCopiesOn()) throw createError({ statusCode: 404, statusMessage: 'The demo is turned off' })
  const parsed = Body.safeParse(await readBody(event).catch(() => undefined))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Missing workspace' })
  const who = await member(event, parsed.data.orgId, 'admin')
  const orgId = await restartDemoCopy(event, parsed.data.orgId, who.userId)
  return { orgId }
})
