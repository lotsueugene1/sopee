import { unfilledSections } from '#shared/library'
import type { ChangeType, RoutingContext } from '#shared/workflow'

/**
 * Sends the open whole-document draft for approval: checks it's ready, routes it through the
 * approval rules and records the sender as its proposer (who can't approve it unless the rules
 * allow self-approval).
 */
export default defineEventHandler(async (event) => {
  const { who, doc, orgId } = await documentFor(event, 'editor')
  if (doc.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'This document is archived. Restore it before changing it.' })
  const rev = await openDraft(doc.id)
  if (!rev) throw createError({ statusCode: 404, statusMessage: 'There is no draft to send. Reload to see the latest.' })
  if (rev.status !== 'draft') throw createError({ statusCode: 409, statusMessage: 'This draft is already with its approvers' })

  const first = rev.base_version === 0
  const sections = (rev.sections ?? []) as { number: string; heading: string; body: string }[]
  const unfilled = unfilledSections(sections)
  if (unfilled.length) throw createError({ statusCode: 400, statusMessage: `Replace the template guidance in ${unfilled.length === 1 ? `section ${unfilled[0]}` : `${unfilled.length} sections (${unfilled.slice(0, 3).join(', ')}${unfilled.length > 3 ? '…' : ''})`} before sending it.` })
  if (!first && rev.title.trim().length < 3) throw createError({ statusCode: 400, statusMessage: 'Say what’s changing in a few words' })
  if (!rev.change_type) throw createError({ statusCode: 400, statusMessage: 'Choose what kind of change this is' })
  if (!first && !rev.rationale.trim()) throw createError({ statusCode: 400, statusMessage: 'Say why it’s changing, so approvers have context' })
  if (!first && rev.after.trim() === rev.before.trim()) throw createError({ statusCode: 400, statusMessage: 'Nothing has changed yet. Edit the document first.' })

  const title = rev.title.trim() || `First version of ${doc.title}`
  const ctx: RoutingContext = {
    documentId: doc.id,
    documentOwnerId: doc.owner_user_id,
    impactedTeams: doc.department ? [doc.department.name] : [],
    text: [title, rev.rationale, rev.after].join('\n').slice(0, 20_000),
    confidence: 1,
    source: 'person',
    changeType: rev.change_type as ChangeType,
    proposerId: who.userId,
  }
  const routed = await routeChange(orgId, ctx)
  await insertApprovals(orgId, rev.id, routed)
  const db = admin()
  const { error } = await db.from('revision').update({
    status: 'pending', title, proposed_by: who.userId, workflow_id: routed.workflowId, self_approval: routed.selfApproval,
  }).eq('id', rev.id).eq('status', 'draft')
  if (error) {
    await db.from('approval').delete().eq('revision_id', rev.id)
    console.warn('[documents] submit failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not send the draft' })
  }
  await auditAs(who, orgId, 'revision.proposed', { type: 'revision', id: rev.ref, label: title }, {
    document: `${doc.number} ${doc.title}`, kind: 'document', first, stages: routed.stages.length, ...(rev.effective_on ? { takes_effect: rev.effective_on } : {}),
  })
  return { ref: rev.ref, stages: routed.stages }
})
