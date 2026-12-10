/**
 * Opens a whole-document draft of a published document, starting from its latest version, or
 * returns the draft already open (one at a time per document).
 */
export default defineEventHandler(async (event) => {
  const { who, doc, orgId } = await documentFor(event, 'editor')
  if (doc.sync_mode !== 'hosted') throw createError({ statusCode: 409, statusMessage: `This document lives in ${doc.platform === 'notion' ? 'Notion' : 'another tool'}. Edit it there, or propose a change to one section here.` })
  if (doc.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'This document is archived. Restore it before changing it.' })
  const open = await openDraft(doc.id)
  if (open) return { ref: open.ref, created: false }

  const db = admin()
  const { data: latest } = await db.from('document_version').select('markdown').eq('document_id', doc.id).eq('version', doc.current_version).maybeSingle()
  const markdown = latest?.markdown ?? ''
  const rev = await insertRevision(orgId, {
    kind: 'document', status: 'draft', title: '', document_id: doc.id, section_id: null, base_version: doc.current_version,
    before: markdown, after: markdown, sections: markdown.trim() ? draftSections(markdown) : [], rationale: '', proposed_by: who.userId,
  }).catch(async (e) => {
    // Someone else opened one at the same moment: use theirs
    const raced = await openDraft(doc.id)
    if (raced) return { id: raced.id, ref: raced.ref }
    throw e
  })
  await auditAs(who, orgId, 'document.draft_started', { type: 'document', id: doc.id, label: `${doc.number} ${doc.title}` }, { revision: rev.ref })
  return { ref: rev.ref, created: true }
})
