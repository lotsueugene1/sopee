import { createHash, randomBytes } from 'node:crypto'
import type { H3Event } from 'h3'
import { DEMO_GUEST_DOMAIN, isDemoGuestEmail } from '#shared/demo'
import { DEFAULT_SETTINGS, parsePolicy } from '#shared/workflow'

/*
 * Private copies of the demo workspace. Everyone who opens Sopee without signing in gets a guest
 * account of their own and a copy of the shared demo workspace (the template, NUXT_DEMO_ORG),
 * made in one database call (public.copy_demo_workspace). In it they can add a transcript, confirm
 * a held decision and approve the change it drafts, and nobody else sees any of it. Its approval
 * rules let them approve their own changes, since everyone else in it is a sample person. "Start over"
 * swaps their copy for a fresh one. Copies expire after NUXT_DEMO_COPY_DAYS (14) days; the
 * background run deletes them with their guest accounts and anything else those accounts made.
 *
 * Guest accounts use a domain that can never receive mail (DEMO_GUEST_DOMAIN), and Sopee never
 * emails one. NUXT_DEMO_COPIES=false turns copies off: visitors share the template again.
 */

/**
 * Copies made for one visitor (by network address) in an hour, starting over included. The address
 * comes from X-Forwarded-For, which a script can vary, so this only slows down a careless loop: the
 * ceilings below are what hold. In development, the tests' own browsers on this machine aren't counted.
 */
const PER_VISITOR_HOUR = 20
/** Copies made for everyone in an hour: a ceiling against scripts, far above real visits */
const PER_HOUR = 300
/** Copies kept at once (each is a few hundred rows). Past any of these, new visitors share the template. */
const MAX_LIVE = 2000

export function demoCopiesOn(): boolean {
  const config = useRuntimeConfig()
  return !!config.public.demo && String(config.demoCopies) !== 'false'
}

function copyDays(): number {
  const n = Number(useRuntimeConfig().demoCopyDays)
  return Number.isFinite(n) && n >= 1 && n <= 90 ? n : 14
}

/** The shared demo workspace copies are made from: the oldest one with the demo's name that isn't a copy */
export async function demoTemplate(): Promise<{ id: string; createdBy: string | null } | null> {
  const name = useRuntimeConfig().demoOrg
  if (!name) return null
  const { data } = await admin().from('organization').select('id, created_by')
    .eq('name', name).eq('demo_copy', false).order('created_at', { ascending: true }).limit(1)
  const row = data?.[0]
  return row ? { id: row.id, createdBy: row.created_by } : null
}

/** A visitor's network address, hashed: enough to count their copies, never kept as it is */
function visitorKey(event: H3Event): string | null {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  if (import.meta.dev && /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(ip)) return null
  return createHash('sha256').update(`sopee-demo:${ip}`).digest('hex').slice(0, 24)
}

/** Refuses another copy when this visitor, or everyone together, made too many in the last hour */
async function limitCopies(visitor: string | null) {
  const db = admin()
  const since = new Date(Date.now() - 3600_000).toISOString()
  const [{ count: all }, { count: live }, { count: theirs }] = await Promise.all([
    db.from('organization').select('id', { count: 'exact', head: true }).eq('demo_copy', true).gte('created_at', since),
    db.from('organization').select('id', { count: 'exact', head: true }).eq('demo_copy', true),
    visitor
      ? db.from('audit_event').select('id', { count: 'exact', head: true }).eq('action', 'demo.copy_made').eq('detail->>visitor', visitor).gte('at', since)
      : Promise.resolve({ count: 0 }),
  ])
  if ((theirs ?? 0) >= PER_VISITOR_HOUR || (all ?? 0) >= PER_HOUR || (live ?? 0) >= MAX_LIVE) {
    throw createError({ statusCode: 429, statusMessage: 'Lots of demo copies were made in the last hour. Try again a little later.' })
  }
}

async function copyTemplate(templateId: string, userId: string, email: string, visitor: string | null, replacing?: string): Promise<string> {
  const expires = new Date(Date.now() + copyDays() * 86400_000).toISOString()
  const { data: orgId, error } = await admin().rpc('copy_demo_workspace', { p_source: templateId, p_owner: userId, p_owner_email: email, p_expires_at: expires })
  if (error || !orgId) throw new Error(`copy failed: ${error?.code} ${error?.message}`)
  // One person runs a copy, and everyone else in it is a sample person: its approval rules let the
  // visitor approve a change they sent, or they could never see it published
  const { data: rules } = await admin().from('approval_workflow').select('id, graph').eq('org_id', orgId).is('document_id', null).maybeSingle()
  const policy = rules ? parsePolicy(rules.graph) : null
  if (rules && policy) {
    const { error: rulesError } = await admin().from('approval_workflow')
      .update({ graph: { ...policy, settings: { ...(policy.settings ?? DEFAULT_SETTINGS), selfApproval: 'allow' } } as any }).eq('id', rules.id)
    if (rulesError) throw new Error(`approval rules not opened up: ${rulesError.code} ${rulesError.message}`)
  }
  await admin().from('audit_event').insert({
    org_id: orgId, actor_user_id: userId, actor_label: 'Sopee', action: 'demo.copy_made', target_type: 'organization', target_id: orgId,
    target_label: 'Private demo copy', detail: { ...(visitor ? { visitor } : {}), expires, ...(replacing ? { started_over: true } : {}) },
  })
  return orgId as string
}

/**
 * A new guest account with its own copy of the demo workspace, for a visitor who isn't signed in.
 * Returns the account's sign-in. Leaves nothing behind if it fails.
 */
export async function makeDemoCopy(event: H3Event): Promise<{ email: string; password: string; orgId: string }> {
  const template = await demoTemplate()
  if (!template) throw new Error(`no workspace named ${useRuntimeConfig().demoOrg}`)
  const visitor = visitorKey(event)
  await limitCopies(visitor)

  // The visitor takes the template owner's place, under the same name, as in the article and video
  const { data: owner } = template.createdBy
    ? await admin().from('org_member').select('display_name').eq('org_id', template.id).eq('user_id', template.createdBy).maybeSingle()
    : { data: null }
  const email = `visitor-${randomBytes(6).toString('hex')}@${DEMO_GUEST_DOMAIN}`
  const password = randomBytes(24).toString('base64url')
  const created = await authAdmin().createUser({ email, password, name: owner?.display_name || 'Visitor', data: { emailVerified: true } })
  const userId = created.data?.user?.id
  if (!userId) throw new Error(`guest account not made: ${created.error?.code} ${created.error?.message}`)
  try {
    const orgId = await copyTemplate(template.id, userId, email, visitor)
    return { email, password, orgId }
  } catch (e) {
    await authAdmin().deleteUser({ userId }).catch(() => {})
    throw e
  }
}

/**
 * Swaps a visitor's copy for a fresh one: the new copy is made first, so they are never left
 * without one, then the old one is deleted. Only the guest who owns a copy can start it over.
 */
export async function restartDemoCopy(event: H3Event, orgId: string, userId: string): Promise<string> {
  const db = admin()
  const { data: org } = await db.from('organization').select('id, demo_copy, created_by').eq('id', orgId).maybeSingle()
  if (!org?.demo_copy || org.created_by !== userId) throw createError({ statusCode: 403, statusMessage: 'Only a private demo copy can start over, by the visitor it was made for' })
  const { data: me } = await db.from('org_member').select('email').eq('org_id', orgId).eq('user_id', userId).maybeSingle()
  const template = await demoTemplate()
  if (!template) throw createError({ statusCode: 503, statusMessage: 'The demo isn’t set up right now' })
  const visitor = visitorKey(event)
  await limitCopies(visitor)
  const fresh = await copyTemplate(template.id, userId, me?.email ?? '', visitor, orgId)
  const { error } = await db.from('organization').delete().eq('id', orgId).eq('demo_copy', true)
  if (error) console.warn('[demo] old copy not deleted; it expires on its own', orgId, error.code, error.message)
  return fresh
}

/**
 * Deletes copies past their expiry, then the guest accounts they were made for, with any other
 * workspace those accounts made. Run by the scheduled background work; a few at a time.
 */
export async function deleteExpiredDemoCopies(limit = 25): Promise<number> {
  const db = admin()
  const { data: expired } = await db.from('organization').select('id, created_by')
    .eq('demo_copy', true).lt('demo_expires_at', new Date().toISOString()).order('demo_expires_at').limit(limit)
  let deleted = 0
  for (const org of expired ?? []) {
    const { error } = await db.from('organization').delete().eq('id', org.id).eq('demo_copy', true)
    if (error) {
      console.warn('[demo] expired copy not deleted', org.id, error.code, error.message)
      continue
    }
    deleted++
    if (!org.created_by) continue
    // A guest account goes when its last copy does
    const { count } = await db.from('organization').select('id', { count: 'exact', head: true }).eq('demo_copy', true).eq('created_by', org.created_by)
    if (count) continue
    const { data: account } = await authAdmin().getUser({ id: org.created_by })
    const email = (account as { user?: { email?: string }; email?: string } | null)?.user?.email ?? (account as { email?: string } | null)?.email
    if (!isDemoGuestEmail(email)) continue
    await db.from('organization').delete().eq('created_by', org.created_by)
    const { error: userError } = await authAdmin().deleteUser({ userId: org.created_by })
    if (userError) console.warn('[demo] guest account not deleted', userError.code, userError.message)
  }
  return deleted
}
