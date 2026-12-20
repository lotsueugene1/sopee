import { z } from 'zod'
import { isUuid } from '#shared/utils/ids'
import { assertReady, decisionContext, draftSection } from '../../../services/intelligence/impact'

const Body = z.object({
  orgId: z.string().uuid(),
  sectionId: z.string().uuid(),
  /** What has to change in the section, from impact analysis */
  change: z.string().trim().max(800).default(''),
})
const DEADLINE_MS = 45_000

/** Drafts one section's new text for a decision. Creates nothing: the person reviews the draft first. */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  const id = getRouterParam(event, 'id') ?? ''
  if (!parsed.success || !isUuid(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')
  const c = await decisionContext(who.db, b.orgId, id)
  assertReady(c)

  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), DEADLINE_MS)
  try {
    return await draftSection(who, c, b.sectionId, b.change, abort.signal)
  } catch (e: any) {
    if (abort.signal.aborted) throw createError({ statusCode: 504, statusMessage: 'Drafting took too long. Try again.' })
    if (e?.statusCode) throw e
    console.error('[draft]', e?.name, e?.message)
    throw createError({ statusCode: 502, statusMessage: 'Drafting isn’t available right now. Try again in a moment.' })
  } finally {
    clearTimeout(timer)
  }
})
