import { z } from 'zod'
import { syncIndex } from '../../services/retrieval'

/*
 * Brings a workspace's search index up to date at once: sections whose text changed since they
 * were indexed are split into passages and embedded again. scripts/check-assistant.mjs calls it;
 * the app relies on the index jobs a publish queues, and searches catch up on their own. Any member
 * may ask (it only refreshes derived data), and it stops well inside the host's 60-second limit:
 * { remaining: true } means call again.
 */
const Body = z.object({ orgId: z.string().uuid() })

export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  await member(event, parsed.data.orgId)
  try {
    return await syncIndex(parsed.data.orgId, { budgetMs: 35_000 })
  } catch (e: any) {
    console.warn('[reindex] failed', e?.name, e?.message)
    throw createError({ statusCode: 502, statusMessage: 'Couldn’t update the search index. Try again.' })
  }
})
