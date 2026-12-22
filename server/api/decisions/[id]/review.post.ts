import { z } from 'zod'
import type { TablesUpdate } from '#shared/types/db'
import { canConfirm } from '#shared/authority'
import type { ChangeType } from '#shared/workflow'
import { isUuid } from '#shared/utils/ids'
import { loadDirectory, makerFor } from '../../../services/intelligence/workspace'

const Body = z.object({
  orgId: z.string().uuid(),
  action: z.enum(['confirm', 'dismiss', 'restore']),
  note: z.string().trim().max(500).default(''),
})

/**
 * Settles a decision the authority rules couldn't: confirming it (it stands, and changes can be
 * drafted from it) or dismissing it (not a decision, or not one that stands). Only owners, admins
 * and people the rules would have allowed to make it can do either.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  const id = getRouterParam(event, 'id') ?? ''
  if (!parsed.success || !isUuid(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')

  const db = admin()
  const { data: d } = await db.from('decision').select('id, ref, org_id, kind, status, impacted_teams, change_type, confirmed_at, authority').eq('id', id).maybeSingle()
  if (!d || d.org_id !== b.orgId) throw createError({ statusCode: 404, statusMessage: 'That decision no longer exists' })
  if (b.action !== 'restore') await assertDecisionUnlocked(b.orgId, d.ref)

  const dir = await loadDirectory(b.orgId)
  const me = makerFor(dir, { userId: who.userId, name: who.name })
  if (!canConfirm(dir.rules, me, { teams: d.impacted_teams ?? [], changeType: (d.change_type ?? null) as ChangeType | null })) {
    throw createError({ statusCode: 403, statusMessage: 'Only owners, admins and people the decision authority rules allow to make this decision can settle it' })
  }

  const now = new Date().toISOString()
  let patch: TablesUpdate<'decision'>
  if (b.action === 'confirm') {
    if (d.kind !== 'decision') throw createError({ statusCode: 409, statusMessage: 'Only decisions can be confirmed. A proposal or suggestion becomes one when someone decides it.' })
    if (d.status === 'dismissed') throw createError({ statusCode: 409, statusMessage: 'Restore this decision before confirming it' })
    if (d.confirmed_at) return { ok: true }
    patch = { confirmed_by: who.userId, confirmed_at: now }
  } else if (b.action === 'dismiss') {
    if (!['detected', 'matched'].includes(d.status)) throw createError({ statusCode: 409, statusMessage: 'A change has already been drafted from this decision. Reject the change request instead.' })
    patch = { status: 'dismissed', confirmed_by: null, confirmed_at: null }
  } else {
    if (d.status !== 'dismissed') return { ok: true }
    patch = { status: 'detected' }
  }
  const { error } = await db.from('decision').update(patch).eq('id', d.id)
  if (error) {
    console.warn('[decision review] update failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not save that' })
  }
  await auditAs(who, b.orgId, `decision.${b.action === 'confirm' ? 'confirmed' : b.action === 'dismiss' ? 'dismissed' : 'restored'}`,
    { type: 'decision', id: d.id, label: d.ref }, { ...(b.note ? { note: b.note } : {}), authority: d.authority })
  return { ok: true }
})
