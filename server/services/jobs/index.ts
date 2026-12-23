import { detectDecisions } from '../intelligence/detect'
import { emailNotification } from '../notifications/email'
import { syncIndex } from '../retrieval'

/*
 * Background jobs, kept in the job table and run by whoever calls runJobs: the scheduled workflow
 * calling POST /api/jobs/run with CRON_SECRET (infra/aws.yaml), and the app itself while someone has
 * Sopee open, after a publish, or when an admin presses "Check now". They read conversations for
 * decisions, index published sections for search, and email notifications nobody has read. Jobs
 * are claimed atomically (claim_jobs), retried with backoff, and given up after a few attempts.
 * Errors are kept as short codes, never content. Each run also tells owners of reviews coming due
 * and reminds people of what still waits on them; the scheduled run deletes expired demo copies.
 */

type Handler = (job: { id: number; org_id: string | null; payload: any }, signal: AbortSignal) => Promise<unknown>

/** An index job's share of the run: a publish changes a few sections, so this is plenty */
const INDEX_BUDGET_MS = 25_000

const HANDLERS: Record<string, Handler> = {
  detect_decisions: async (job, signal) => {
    if (!job.org_id || typeof job.payload?.conversation_id !== 'string') return
    return detectDecisions(job.org_id, job.payload.conversation_id, { signal })
  },
  // Publishing queues one per section it changed. The index works out for itself what is out of
  // date, so the first of a workspace's jobs brings all of it up to date and the rest find nothing
  // left to do. A failed embedding or save is retried; anything the budget leaves behind is caught
  // up before the next search, as it always is.
  embed_section: async (job, signal) => {
    if (!job.org_id) return
    const r = await syncIndex(job.org_id, { budgetMs: INDEX_BUDGET_MS, signal })
    if (r.failed) throw Object.assign(new Error(`${r.failed} sections were not saved to the index`), { code: 'index_save' })
    return r
  },
  // A notification nobody has read five minutes on, by email (private.notify queues it). A mail
  // server that refuses it is tried again; one that isn't set up, or a kind turned off, is skipped.
  notification_email: async (job) => emailNotification(job.payload ?? {}),
}
export const JOB_KINDS = Object.keys(HANDLERS)

const MAX_ATTEMPTS = 5
/** Don't start another job when less than this is left of the budget */
const MIN_LEFT_MS = 15_000

/** `reminded`: how many things people were reminded of; `expiredCopies`: demo copies deleted */
export interface RunResult { done: number; failed: number; retrying: number; remaining: number; reminded: number; expiredCopies?: number; ms: number }

export async function runJobs(opts: { orgId?: string; budgetMs: number }): Promise<RunResult> {
  const db = admin()
  const started = Date.now()
  const out: RunResult = { done: 0, failed: 0, retrying: 0, remaining: 0, reminded: 0, ms: 0 }

  // Owners hear when a document they own comes due for review: the database tells each once per
  // due date, so asking on every run costs one query
  const { error: dueError } = await db.rpc('notify_reviews_due', { p_org: opts.orgId ?? undefined })
  if (dueError) console.warn('[jobs] review notices failed', dueError.code, dueError.message)
  // What's still waiting on people is told again on weekday mornings, as often as each workspace
  // chooses: the database reminds each workspace once a day, from 9:00 its time
  const { data: reminded, error: remindError } = await db.rpc('send_reminders', { p_org: opts.orgId ?? undefined })
  if (remindError) console.warn('[jobs] reminders failed', remindError.code, remindError.message)
  out.reminded = reminded ?? 0
  // Notifications are kept 30 days
  const { error: clearError } = await db.rpc('clear_old_notifications')
  if (clearError) console.warn('[jobs] clearing old notifications failed', clearError.code, clearError.message)
  // The scheduled run, for every workspace, also deletes visitors' demo copies that have expired
  if (!opts.orgId) out.expiredCopies = await deleteExpiredDemoCopies().catch((e) => {
    console.warn('[jobs] expired demo copies not deleted', e instanceof Error ? e.message : e)
    return 0
  })

  while (opts.budgetMs - (Date.now() - started) > MIN_LEFT_MS) {
    const { data: claimed, error } = await db.rpc('claim_jobs', { p_kinds: JOB_KINDS, p_org: opts.orgId ?? undefined, p_limit: 1 })
    if (error) {
      console.warn('[jobs] claim failed', error.code, error.message)
      break
    }
    const job = (claimed as any[] | null)?.[0]
    if (!job) break

    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), Math.max(5_000, opts.budgetMs - (Date.now() - started) - 3_000))
    try {
      await HANDLERS[job.kind]!(job, ac.signal)
      await db.from('job').update({ status: 'done', last_error: null, locked_at: null }).eq('id', job.id)
      out.done++
    } catch (e: any) {
      const code = ac.signal.aborted ? 'timeout' : String(e?.status ?? e?.code ?? e?.name ?? 'error').slice(0, 60)
      console.warn('[jobs] failed', job.kind, job.id, code, e?.message)
      if (job.attempts >= MAX_ATTEMPTS) {
        await db.from('job').update({ status: 'failed', last_error: code, locked_at: null }).eq('id', job.id)
        out.failed++
      } else {
        const wait = Math.min(60, 2 ** job.attempts) * 60_000
        await db.from('job').update({ status: 'queued', last_error: code, locked_at: null, run_after: new Date(Date.now() + wait).toISOString() }).eq('id', job.id)
        out.retrying++
      }
    } finally {
      clearTimeout(timer)
    }
  }

  let q = db.from('job').select('id', { count: 'exact', head: true }).eq('status', 'queued').in('kind', JOB_KINDS).lte('run_after', new Date().toISOString())
  if (opts.orgId) q = q.eq('org_id', opts.orgId)
  const { count } = await q
  out.remaining = count ?? 0
  out.ms = Date.now() - started
  return out
}

/**
 * Asks for a conversation to be read for decisions. Several messages in quick succession are read
 * once: a queued request is pushed back rather than repeated.
 */
export async function queueDetection(orgId: string, conversationId: string, delayMs = 0) {
  const db = admin()
  const runAfter = new Date(Date.now() + delayMs).toISOString()
  const { data: waiting } = await db.from('job').select('id').eq('kind', 'detect_decisions').eq('status', 'queued')
    .eq('org_id', orgId).contains('payload', { conversation_id: conversationId }).limit(1)
  if (waiting?.length) {
    await db.from('job').update({ run_after: runAfter }).eq('id', waiting[0]!.id)
    return
  }
  const { error } = await db.from('job').insert({
    org_id: orgId, kind: 'detect_decisions', payload: { conversation_id: conversationId }, run_after: runAfter,
    idempotency_key: `detect_decisions:${conversationId}:${Date.now()}`,
  })
  if (error && error.code !== '23505') console.warn('[jobs] queue failed', error.code, error.message)
}
