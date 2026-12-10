import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import type { H3Event } from 'h3'
import type { Database } from '#shared/types/db'

/*
 * Server-side access to the backend. Two kinds of client:
 *  - asUser(event): the caller's own JWT, so row level security applies exactly as in the browser.
 *  - admin(): service_role (a SigV4 signature, bypasses RLS) for writes the user may not make
 *    directly, like storing OAuth tokens. Server code only; never reachable from the browser.
 */
const url = () => {
  const u = process.env.AMPLIFY_BACKEND_URL ?? useRuntimeConfig().public.amplifyBackendUrl
  if (!u) throw createError({ statusCode: 500, statusMessage: 'The backend URL is not configured' })
  return u
}

let adminClient: ReturnType<typeof createClient<Database>> | undefined
export function admin() {
  adminClient ??= createClient<Database>(url(), { awsCredentialsProvider: fromNodeProviderChain() })
  return adminClient
}

let authAdminClient: ReturnType<typeof createServerAdmin> | undefined
/** User accounts as service_role (rename a user). Server code only. */
export function authAdmin() {
  authAdminClient ??= createServerAdmin({ baseUrl: `${url().replace(/\/+$/, '')}/auth`, awsCredentialsProvider: fromNodeProviderChain() })
  return authAdminClient
}

function bearer(event: H3Event): string {
  const h = getHeader(event, 'authorization') ?? ''
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : ''
  if (!token) throw createError({ statusCode: 401, statusMessage: 'Sign in again to continue' })
  return token
}

/** The user id inside a JWT. Unverified here: every query made with the token is verified by the backend. */
function subject(token: string): string {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'))
    if (typeof payload.sub === 'string' && payload.sub) return payload.sub
  } catch {}
  throw createError({ statusCode: 401, statusMessage: 'Sign in again to continue' })
}

export type Role = 'owner' | 'admin' | 'approver' | 'viewer'

/**
 * Who is calling, in which workspace, with what role. The membership read runs with the
 * caller's token, so a forged or expired token gets no row and the request is refused.
 */
export async function member(event: H3Event, orgId: unknown, need: 'member' | 'editor' | 'admin' = 'member') {
  if (typeof orgId !== 'string' || !/^[0-9a-f-]{36}$/i.test(orgId)) throw createError({ statusCode: 400, statusMessage: 'Missing workspace' })
  const token = bearer(event)
  const userId = subject(token)
  const db = createClient<Database>(url(), useRuntimeConfig().public.amplifyBackendPublishableKey, { webTokenProvider: async () => token })
  const { data, error } = await db.from('org_member').select('role, display_name').eq('org_id', orgId).eq('user_id', userId).maybeSingle()
  if (error) {
    console.warn('[member] lookup failed', error.code, error.message)
    throw createError({ statusCode: 401, statusMessage: 'Sign in again to continue' })
  }
  if (!data) throw createError({ statusCode: 403, statusMessage: 'You are not a member of this workspace' })
  const role = data.role as Role
  const ok = need === 'member' || (need === 'editor' ? role !== 'viewer' : role === 'owner' || role === 'admin')
  if (!ok) throw createError({ statusCode: 403, statusMessage: need === 'admin' ? 'Only owners and admins can do this' : 'Viewers can’t do this' })
  return { userId, role, name: data.display_name as string, db, token }
}

/** Writes an audit entry as service_role on behalf of a verified user. */
export async function auditAs(who: { userId: string; name: string }, orgId: string, action: string, target: { type: string; id: string; label: string }, detail: Record<string, unknown> = {}) {
  const { error } = await admin().from('audit_event').insert({
    org_id: orgId, actor_user_id: who.userId, actor_label: who.name || 'Sopee', action,
    target_type: target.type, target_id: target.id, target_label: target.label, detail: detail as any,
  })
  if (error) console.warn('[audit] insert failed', error.code, error.message)
}
