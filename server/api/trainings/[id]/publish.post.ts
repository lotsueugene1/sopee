/** Everyone it's assigned to is assigned from now; it can be archived but not unpublished */
export default defineEventHandler(async (event) => {
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status !== 'draft') throw createError({ statusCode: 409, statusMessage: 'It’s already published' })
  const { data: steps } = await admin().from('training_step').select('document(status)').eq('training_id', training.id)
  if (!(steps ?? []).some((s) => (s.document as unknown as { status: string } | null)?.status === 'published')) {
    throw createError({ statusCode: 409, statusMessage: 'Add a published document before publishing the training' })
  }
  await touchTraining(training.id, { status: 'published', published_at: new Date().toISOString() })
  await auditAs(who, orgId, 'training.published', trainingTarget(training))
  return { ok: true }
})
