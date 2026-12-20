import { z } from 'zod'
import { addMonths, retentionYears } from '#shared/library'

const Body = z.object({ orgId: z.string().uuid(), reason: z.string().trim().min(3, 'Say why it’s being retired').max(500) })

/**
 * Retires a document: it disappears for viewers, can't be changed, and is kept with every version
 * for the workspace's retention period (at least six years when it handles PHI). Open changes to
 * it are closed as outdated.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const { who, doc, orgId } = await documentFor(event, 'editor')
  if (!mayManage(who, doc)) throw createError({ statusCode: 403, statusMessage: 'Only the document’s owner or an admin can archive it' })
  if (doc.status !== 'published') throw createError({ statusCode: 409, statusMessage: doc.status === 'draft' ? 'Discard a draft instead of archiving it' : 'It’s already archived' })

  const org = doc.organization
  const years = retentionYears(org?.document_retention_years ?? 6, !!org?.handles_phi)
  const retainUntil = addMonths(todayInZone(org?.time_zone), years * 12)
  const db = admin()
  // Their own open changes, closed by archiving, don't tell them they can no longer be published
  const { data: mine } = await db.from('revision').select('id, change_set_id')
    .eq('document_id', doc.id).eq('proposed_by', who.userId).in('status', ['draft', 'pending', 'changes_requested'])
  const own = await ownNotice(who.userId, (mine ?? []).map((r) => `outcome:${r.change_set_id ?? r.id}:stale`))
  const { data: closed } = await db.from('revision').update({ status: 'stale' })
    .eq('document_id', doc.id).in('status', ['draft', 'pending', 'changes_requested']).select('ref')
  const { error } = await db.from('document').update({
    status: 'archived', archived_at: new Date().toISOString(), archived_by: who.userId, archive_reason: parsed.data.reason, retain_until: retainUntil,
  }).eq('id', doc.id)
  if (error) {
    console.warn('[documents] archive failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not archive the document' })
  }
  await own.takeBack()
  await auditAs(who, orgId, 'document.archived', { type: 'document', id: doc.id, label: `${doc.number} ${doc.title}` }, { reason: parsed.data.reason, retain_until: retainUntil, closed: (closed ?? []).map((r) => r.ref) })
  return { retainUntil }
})
