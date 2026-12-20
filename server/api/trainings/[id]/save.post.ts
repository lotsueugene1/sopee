import { z } from 'zod'
import { DESCRIPTION_MAX, MAX_DUE_DAYS, MAX_STEPS, TITLE_MAX } from '#shared/training'

const Body = z.object({
  orgId: z.string().uuid(),
  title: z.string().trim().min(1, 'Give the training a title').max(TITLE_MAX, `Keep the title under ${TITLE_MAX} characters`).optional(),
  description: z.string().trim().max(DESCRIPTION_MAX, `Keep the description under ${DESCRIPTION_MAX.toLocaleString('en-US')} characters`).optional(),
  inOrder: z.boolean().optional(),
  dueDays: z.number().int().min(1, 'A due date is at least a day after it’s assigned').max(MAX_DUE_DAYS, `A due date is at most ${MAX_DUE_DAYS} days after it’s assigned`).nullable().optional(),
  /** Its documents, in order */
  documentIds: z.array(z.string().uuid()).max(MAX_STEPS, `A training has at most ${MAX_STEPS} documents`).optional(),
  /** Whether everyone who finishes it from now on gets a certificate of completion */
  certificate: z.boolean().optional(),
  /** Whether anyone with a certificate's number can check it, without signing in */
  certificateCheckable: z.boolean().optional(),
})

/** Changes apply to everyone assigned at once: a document added is one more for each of them to read */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'Restore the training before changing it' })
  const db = admin()

  const changed: string[] = []
  const patch: Record<string, unknown> = {}
  if (b.title !== undefined && b.title !== training.title) { patch.title = b.title; changed.push('title') }
  if (b.description !== undefined) { patch.description = b.description; changed.push('description') }
  if (b.inOrder !== undefined && b.inOrder !== training.in_order) { patch.in_order = b.inOrder; changed.push('order') }
  if (b.dueDays !== undefined && b.dueDays !== training.due_days) { patch.due_days = b.dueDays; changed.push('due date') }
  if (b.certificate !== undefined && b.certificate !== training.certificate) { patch.certificate = b.certificate; changed.push('certificate') }
  if (b.certificateCheckable !== undefined && b.certificateCheckable !== training.certificate_checkable) { patch.certificate_checkable = b.certificateCheckable; changed.push('certificate check') }

  if (b.documentIds) {
    const ids = [...new Set(b.documentIds)]
    const { data: docs } = ids.length ? await db.from('document').select('id, status').eq('org_id', orgId).in('id', ids) : { data: [] }
    const { data: kept } = await db.from('training_step').select('document_id').eq('training_id', training.id)
    const already = new Set((kept ?? []).map((s) => s.document_id))
    const found = new Map((docs ?? []).map((d) => [d.id, d.status]))
    // Only documents in force can be added; one archived since it was added may stay where it is
    if (ids.some((id) => !found.has(id) || (found.get(id) !== 'published' && !already.has(id)))) {
      throw createError({ statusCode: 409, statusMessage: 'Only published documents can be part of a training' })
    }
    const { error: cleared } = await db.from('training_step').delete().eq('training_id', training.id)
    const { error: added } = cleared || !ids.length ? { error: cleared } : await db.from('training_step').insert(ids.map((document_id, position) => ({ org_id: orgId, training_id: training.id, position, document_id })))
    if (cleared || added) {
      console.warn('[training] steps failed', (cleared ?? added)!.code, (cleared ?? added)!.message)
      throw createError({ statusCode: 500, statusMessage: 'Could not save the training’s documents' })
    }
    changed.push('documents')
  }

  await touchTraining(training.id, patch)
  if (changed.length) await auditAs(who, orgId, 'training.updated', trainingTarget({ id: training.id, title: b.title ?? training.title }), { changed })
  return { ok: true }
})
