/**
 * Deletes a document for good.
 * - Never published (a draft with no versions): an admin, its owner or whoever started its draft.
 * - Archived: admins, once its retention period is over.
 * A published document is archived, not deleted. The database refuses anything else, and the
 * audit log keeps the record that the document existed.
 */
export default defineEventHandler(async (event) => {
  const { who, doc, orgId } = await documentFor(event, 'editor')
  const isAdmin = who.role === 'owner' || who.role === 'admin'
  const label = `${doc.number} ${doc.title}`

  if (doc.status === 'draft' && doc.current_version === 0) {
    const rev = await openDraft(doc.id)
    if (!mayManage(who, doc) && rev?.proposed_by !== who.userId) {
      throw createError({ statusCode: 403, statusMessage: 'Only an admin, its owner or whoever started it can delete this draft' })
    }
    const { error } = await admin().from('document').delete().eq('id', doc.id)
    if (error) throw createError({ statusCode: 409, statusMessage: error.message || 'Could not delete the document' })
    await auditAs(who, orgId, 'document.discarded', { type: 'document', id: doc.id, label }, { was: rev?.status ?? 'no open draft' })
    return { ok: true }
  }

  if (!isAdmin) throw createError({ statusCode: 403, statusMessage: 'Only admins can delete archived documents' })
  if (doc.status !== 'archived') throw createError({ statusCode: 409, statusMessage: 'Archive the document first' })
  const today = todayInZone(doc.organization?.time_zone)
  if (doc.retain_until && doc.retain_until > today) throw createError({ statusCode: 409, statusMessage: `This document is kept until ${doc.retain_until}` })
  const { error } = await admin().from('document').delete().eq('id', doc.id)
  if (error) throw createError({ statusCode: 409, statusMessage: error.message || 'Could not delete the document' })
  await auditAs(who, orgId, 'document.deleted', { type: 'document', id: doc.id, label }, { retained_until: doc.retain_until })
  return { ok: true }
})
