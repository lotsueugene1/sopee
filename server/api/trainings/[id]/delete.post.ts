/** Only a draft, which nobody has been assigned: a published training is archived, so what people finished stays */
export default defineEventHandler(async (event) => {
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status !== 'draft') throw createError({ statusCode: 409, statusMessage: 'Archive a published training instead of deleting it' })
  const { error } = await admin().from('training').delete().eq('id', training.id)
  if (error) {
    console.warn('[training] delete failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not delete the training' })
  }
  await auditAs(who, orgId, 'training.deleted', trainingTarget(training))
  return { ok: true }
})
