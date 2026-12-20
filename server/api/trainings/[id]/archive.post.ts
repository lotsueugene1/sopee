/** Off everyone's list, with what they finished kept; it can be restored */
export default defineEventHandler(async (event) => {
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status !== 'published') throw createError({ statusCode: 409, statusMessage: training.status === 'draft' ? 'Delete a draft instead of archiving it' : 'It’s already archived' })
  await touchTraining(training.id, { status: 'archived', archived_at: new Date().toISOString() })
  await auditAs(who, orgId, 'training.archived', trainingTarget(training))
  return { ok: true }
})
