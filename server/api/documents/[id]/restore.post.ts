/** Brings an archived document back into force (admins). Its review date stays as it was, so it may be due at once. */
export default defineEventHandler(async (event) => {
  const { who, doc, orgId } = await documentFor(event, 'admin')
  if (doc.status !== 'archived') throw createError({ statusCode: 409, statusMessage: 'This document isn’t archived' })
  const { error } = await admin().from('document').update({
    status: 'published', archived_at: null, archived_by: null, archive_reason: null, retain_until: null,
  }).eq('id', doc.id)
  if (error) {
    console.warn('[documents] restore failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not restore the document' })
  }
  await auditAs(who, orgId, 'document.restored', { type: 'document', id: doc.id, label: `${doc.number} ${doc.title}` })
  return { ok: true }
})
