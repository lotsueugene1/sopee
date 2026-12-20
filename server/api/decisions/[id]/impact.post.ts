import { z } from 'zod'
import { isUuid } from '#shared/utils/ids'
import { assertReady, analyzeImpact, decisionContext } from '../../../services/intelligence/impact'

const Body = z.object({ orgId: z.string().uuid() })
const DEADLINE_MS = 50_000

/**
 * Finds the SOP sections a decision changes and keeps the result on the decision, so everyone
 * who opens it sees the same analysis. Searches only what the caller can read.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  const id = getRouterParam(event, 'id') ?? ''
  if (!parsed.success || !isUuid(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const who = await member(event, parsed.data.orgId, 'editor')
  const c = await decisionContext(who.db, parsed.data.orgId, id)
  assertReady(c)

  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), DEADLINE_MS)
  try {
    const impact = await analyzeImpact(who, c, abort.signal)
    const { error } = await admin().from('decision').update({ impact: impact as any, impact_at: impact.analyzedAt }).eq('id', c.id)
    if (error) console.warn('[impact] save failed', error.code, error.message)
    return impact
  } catch (e: any) {
    if (abort.signal.aborted) throw createError({ statusCode: 504, statusMessage: 'Impact analysis took too long. Try again.' })
    if (e?.statusCode) throw e
    console.error('[impact]', e?.name, e?.message)
    throw createError({ statusCode: 502, statusMessage: 'Impact analysis isn’t available right now. Try again in a moment.' })
  } finally {
    clearTimeout(timer)
  }
})
