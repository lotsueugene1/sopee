import { z } from 'zod'
import { addMonths } from '#shared/library'

const Body = z.object({
  orgId: z.string().uuid(),
  outcome: z.enum(['current', 'needs_revision'], { message: 'Say whether the document is still current' }),
  note: z.string().trim().max(2000).optional(),
})

/**
 * Records a periodic review, signed with the reviewer's name. "Still current" sets the next review
 * one interval from today; "needs revising" keeps the due date and the caller opens a draft.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const { who, doc, orgId } = await documentFor(event, 'editor')
  if (!mayManage(who, doc)) throw createError({ statusCode: 403, statusMessage: 'Only the document’s owner or an admin can review it' })
  if (doc.status !== 'published') throw createError({ statusCode: 409, statusMessage: doc.status === 'draft' ? 'A draft is reviewed by approving it' : 'This document is archived' })
  if (b.outcome === 'needs_revision' && !b.note) throw createError({ statusCode: 400, statusMessage: 'Say what needs revising' })

  const today = todayInZone(doc.organization?.time_zone)
  const next = b.outcome === 'current' ? addMonths(today, doc.review_interval_months) : doc.next_review_on
  const db = admin()
  const { error } = await db.from('document_review').insert({
    org_id: orgId, document_id: doc.id, version: doc.current_version, outcome: b.outcome, note: b.note ?? null,
    reviewed_by: who.userId, signed_name: signerName(who), next_review_on: next,
  })
  if (error) {
    console.warn('[documents] review failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not record the review' })
  }
  if (b.outcome === 'current') await db.from('document').update({ next_review_on: next }).eq('id', doc.id)
  await auditAs(who, orgId, 'document.reviewed', { type: 'document', id: doc.id, label: `${doc.number} ${doc.title}` }, { outcome: b.outcome, note: b.note ?? null, next_review_on: next })
  return { nextReviewOn: next }
})
