import type { H3Event } from 'h3'
import { isUuid } from '#shared/utils/ids'

export type TrainingRecord = { id: string; org_id: string; title: string; status: 'draft' | 'published' | 'archived'; owner_user_id: string | null; due_days: number | null; in_order: boolean; certificate: boolean; certificate_checkable: boolean }

/**
 * The training in the route, read through the caller's own session so row level security decides whether it
 * exists for them. Changing one needs an approver's access or more, and to own it or be a workspace owner or admin.
 */
export async function trainingFor(event: H3Event, need: 'member' | 'manage' = 'member') {
  const id = getRouterParam(event, 'id')
  const orgId = getMethod(event) === 'GET' ? getQuery(event).orgId : (await readBody<{ orgId?: unknown }>(event).catch(() => ({} as { orgId?: unknown })))?.orgId
  const who = await member(event, orgId, need === 'manage' ? 'editor' : 'member')
  if (!isUuid(id)) throw createError({ statusCode: 400, statusMessage: 'Missing training' })
  const { data } = await who.db.from('training').select('id, org_id, title, status, owner_user_id, due_days, in_order, certificate, certificate_checkable').eq('id', id).maybeSingle()
  if (!data || data.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That training no longer exists' })
  const training = data as TrainingRecord
  if (need === 'manage') {
    if (!mayManage(who, training)) throw createError({ statusCode: 403, statusMessage: 'Only its owner, or a workspace owner or admin, can change this training' })
  }
  return { who, training, orgId: orgId as string }
}

export const trainingTarget = (t: { id: string; title: string }) => ({ type: 'training', id: t.id, label: t.title })

export async function touchTraining(id: string, patch: Record<string, unknown> = {}) {
  const { error } = await admin().from('training').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) {
    console.warn('[training] update failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the training' })
  }
}
