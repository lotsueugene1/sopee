import { z } from 'zod'
import { DOC_TYPES, addMonths, intervalLabel, type DocType } from '#shared/library'

const Body = z.object({
  orgId: z.string().uuid(),
  title: z.string().trim().min(1, 'Give the document a title').max(200).optional(),
  docType: z.enum(Object.keys(DOC_TYPES) as [DocType, ...DocType[]]).optional(),
  departmentId: z.string().uuid().optional(),
  ownerId: z.string().min(1).optional(),
  reviewIntervalMonths: z.number().int().min(1).max(60).optional(),
  requiresAcknowledgment: z.boolean().optional(),
})

/**
 * Changes a document's control properties. The number never changes, even when the document moves
 * to another department. Each change is recorded in the audit log with its old and new value.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const { who, doc, orgId } = await documentFor(event, 'editor')
  if (doc.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'This document is archived. Restore it before changing it.' })
  if (!mayManage(who, doc)) throw createError({ statusCode: 403, statusMessage: 'Only the document’s owner or an admin can change its properties' })
  const db = admin()

  const patch: Record<string, unknown> = {}
  const detail: Record<string, unknown> = {}
  if (b.title !== undefined && b.title !== doc.title) { patch.title = b.title; detail.title = [doc.title, b.title] }
  if (b.docType !== undefined && b.docType !== doc.doc_type) { patch.doc_type = b.docType; detail.type = [DOC_TYPES[doc.doc_type as DocType]?.label, DOC_TYPES[b.docType].label] }
  if (b.departmentId !== undefined && b.departmentId !== doc.department_id) {
    const { data: dep } = await db.from('department').select('id, name').eq('id', b.departmentId).eq('org_id', orgId).maybeSingle()
    if (!dep) throw createError({ statusCode: 400, statusMessage: 'That department no longer exists' })
    patch.department_id = dep.id
    detail.department = [doc.department?.name ?? '', dep.name]
  }
  if (b.ownerId !== undefined && b.ownerId !== doc.owner_user_id) {
    const { data: owner } = await db.from('org_member').select('user_id, role, display_name').eq('org_id', orgId).eq('user_id', b.ownerId).maybeSingle()
    if (!owner || owner.role === 'viewer') throw createError({ statusCode: 400, statusMessage: 'The owner has to be a member who can approve changes' })
    patch.owner_user_id = owner.user_id
    detail.owner = owner.display_name
  }
  if (b.reviewIntervalMonths !== undefined && b.reviewIntervalMonths !== doc.review_interval_months) {
    patch.review_interval_months = b.reviewIntervalMonths
    detail.review_interval = [intervalLabel(doc.review_interval_months), intervalLabel(b.reviewIntervalMonths)]
    // The next review moves with the interval, counted from the last review or the version in force
    if (doc.current_version > 0) {
      const [{ data: lastReview }, { data: latest }] = await Promise.all([
        db.from('document_review').select('reviewed_at').eq('document_id', doc.id).eq('outcome', 'current').order('reviewed_at', { ascending: false }).limit(1).maybeSingle(),
        db.from('document_version').select('effective_on').eq('document_id', doc.id).eq('version', doc.current_version).maybeSingle(),
      ])
      const zone = doc.organization?.time_zone ?? 'UTC'
      const reviewed = lastReview ? new Date(lastReview.reviewed_at).toLocaleDateString('en-CA', { timeZone: zone }) : null
      const from = [reviewed, latest?.effective_on].filter(Boolean).sort().at(-1)
      if (from) patch.next_review_on = addMonths(from, b.reviewIntervalMonths)
    }
  }
  if (b.requiresAcknowledgment !== undefined && b.requiresAcknowledgment !== doc.requires_acknowledgment) {
    patch.requires_acknowledgment = b.requiresAcknowledgment
    detail.acknowledgment = b.requiresAcknowledgment ? 'required' : 'not required'
  }
  if (!Object.keys(patch).length) return { changed: false }

  // Turning it on asks everyone to confirm the version in force, but not the person who turned it on
  const own = patch.requires_acknowledgment === true ? await ownNotice(who.userId, `acknowledge:${doc.id}:${doc.current_version}`) : null
  const { error } = await db.from('document').update({ ...patch, updated_at: new Date().toISOString() } as any).eq('id', doc.id)
  if (error) {
    console.warn('[documents] properties failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the properties' })
  }
  await own?.takeBack()
  await auditAs(who, orgId, 'document.updated', { type: 'document', id: doc.id, label: `${doc.number} ${(patch.title as string) ?? doc.title}` }, detail)
  return { changed: true }
})
