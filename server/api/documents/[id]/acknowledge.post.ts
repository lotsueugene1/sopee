import { z } from 'zod'

const Body = z.object({ orgId: z.string().uuid(), version: z.number().int().min(1) })

/** Whether one of their published trainings has them read this document */
async function inTraining(documentId: string, userId: string) {
  const { data } = await admin().from('training_step').select('training!inner(status, training_enrollment!inner(user_id))')
    .eq('document_id', documentId).eq('training.status', 'published').eq('training.training_enrollment.user_id', userId).limit(1)
  return !!data?.length
}

/** A member confirms they read and understood the current version, because the document or a training of theirs asks. Signed with their name. */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const { who, doc, orgId } = await documentFor(event, 'member')
  if (doc.status !== 'published') throw createError({ statusCode: 409, statusMessage: 'Only documents in force can be acknowledged' })
  if (!doc.requires_acknowledgment && !(await inTraining(doc.id, who.userId))) throw createError({ statusCode: 409, statusMessage: 'This document doesn’t ask for acknowledgment' })
  if (parsed.data.version !== doc.current_version) throw createError({ statusCode: 409, statusMessage: 'A newer version was published. Read that one first.' })

  const { error } = await admin().from('document_acknowledgment').insert({
    org_id: orgId, document_id: doc.id, version: doc.current_version, user_id: who.userId, signed_name: signerName(who),
  })
  if (error && error.code !== '23505' && error.code !== 'WRITE_CONFLICT') {
    console.warn('[documents] acknowledge failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not record your acknowledgment' })
  }
  if (!error) await auditAs(who, orgId, 'document.acknowledged', { type: 'document', id: doc.id, label: `${doc.number} ${doc.title}` }, { version: doc.current_version })
  return { ok: true }
})
