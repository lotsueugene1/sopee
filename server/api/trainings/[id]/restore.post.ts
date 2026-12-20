/** Back on the lists of those it's assigned to, as published */
export default defineEventHandler(async (event) => {
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status !== 'archived') throw createError({ statusCode: 409, statusMessage: 'Only an archived training can be restored' })
  await touchTraining(training.id, { status: 'published', archived_at: null })
  await auditAs(who, orgId, 'training.restored', trainingTarget(training))
  return { ok: true }
})
