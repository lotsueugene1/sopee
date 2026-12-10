import { timingSafeEqual } from 'node:crypto'

/**
 * The retention run, for a scheduler outside Sopee (EventBridge Scheduler, a GitHub Actions
 * cron, …) to call hourly with `Authorization: Bearer $MAINTENANCE_SECRET`. Deletes expired
 * meeting transcripts and retries provider deletions. Members never see expired transcript
 * lines even between runs: the database hides them.
 */
export default defineEventHandler(async (event) => {
  const secret = process.env.MAINTENANCE_SECRET ?? ''
  if (secret.length < 32) throw createError({ statusCode: 503, statusMessage: 'Maintenance is not configured' })
  const given = Buffer.from((getHeader(event, 'authorization') ?? '').replace(/^Bearer\s+/i, ''))
  const expected = Buffer.from(secret)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  return await runRetention({ force: true })
})
