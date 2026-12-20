import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { runJobs } from '../../services/jobs'

/*
 * Runs due background jobs (reading conversations for decisions, indexing published sections for
 * search).
 *
 * Two callers:
 * - A signed-in member, for their own workspace: the app calls this while it's open and after a
 *   publish, and admins can press "Check now".
 * - The scheduled workflow (infra/aws.yaml: EventBridge Scheduler starting AWS Step Functions), for
 *   every workspace, with `Authorization: Bearer <CRON_SECRET>`. It calls again while `remaining`
 *   says work is left, so each call stays within the host's minute.
 */

const Body = z.object({ orgId: z.string().uuid().optional(), now: z.boolean().optional() })
/** The host stops a request at 60 seconds */
const BUDGET_MS = 45_000

function isScheduler(header: string | undefined) {
  const secret = process.env.CRON_SECRET ?? ''
  if (secret.length < 32 || !header?.startsWith('Bearer ')) return false
  const given = Buffer.from(header.slice(7))
  const want = Buffer.from(secret)
  return given.length === want.length && timingSafeEqual(given, want)
}

export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })

  if (isScheduler(getHeader(event, 'authorization'))) return runJobs({ orgId: parsed.data.orgId, budgetMs: BUDGET_MS })

  if (!parsed.data.orgId) throw createError({ statusCode: 400, statusMessage: 'Say which workspace' })
  const who = await member(event, parsed.data.orgId)
  // "Check now": read conversations that were waiting for a burst of messages to finish
  if (parsed.data.now && who.role !== 'viewer') {
    await admin().from('job').update({ run_after: new Date().toISOString() })
      .eq('org_id', parsed.data.orgId).eq('status', 'queued').eq('kind', 'detect_decisions').gt('run_after', new Date().toISOString())
  }
  return runJobs({ orgId: parsed.data.orgId, budgetMs: BUDGET_MS })
})
