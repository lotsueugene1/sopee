/**
 * Throws away the open whole-document draft. Its proposer or an admin can. A document that was
 * never published goes with its only draft.
 */
export default defineEventHandler(async (event) => {
  const { who, doc, orgId } = await documentFor(event, 'editor')
  const rev = await openDraft(doc.id)
  if (!rev) throw createError({ statusCode: 404, statusMessage: 'There is no draft to discard' })
  const isAdmin = who.role === 'owner' || who.role === 'admin'
  if (!isAdmin && rev.proposed_by !== who.userId) throw createError({ statusCode: 403, statusMessage: 'Only whoever started this draft or an admin can discard it' })

  const db = admin()
  const label = `${doc.number} ${doc.title}`
  if (doc.current_version === 0) {
    const { error } = await db.from('document').delete().eq('id', doc.id)
    if (error) throw createError({ statusCode: 409, statusMessage: 'Could not discard the document' })
    await auditAs(who, orgId, 'document.discarded', { type: 'document', id: doc.id, label })
    return { deletedDocument: true }
  }
  const { error } = await db.from('revision').delete().eq('id', rev.id)
  if (error) throw createError({ statusCode: 500, statusMessage: 'Could not discard the draft' })
  await auditAs(who, orgId, 'revision.discarded', { type: 'revision', id: rev.ref, label: rev.title || `Draft of ${doc.title}` }, { document: label, was: rev.status })
  return { deletedDocument: false }
})
