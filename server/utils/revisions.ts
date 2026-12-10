import { readyToDraft, type AuthorityStatus, type DecisionKind } from '#shared/decisions'
import { DEFAULT_SETTINGS, changeSource, effectivePolicy, route, validate, type ChangeType, type RoutingContext } from '#shared/workflow'

/*
 * Routing a change through the workspace's approval rules, shared by section proposals and
 * whole-document drafts. The server picks the approvers, so nobody can skip a step by crafting a
 * request; browsers can't insert revisions or approvals themselves.
 */

export interface Routed {
  stages: { label: string; mode: 'all' | 'any'; approvers: string[] }[]
  workflowId: string | null
  selfApproval: boolean
}

/** Who approves a change with this context, under the rules in force now. Throws 409 when nobody can. */
export async function routeChange(orgId: string, ctx: RoutingContext): Promise<Routed> {
  const db = admin()
  const { data: rows } = await db.from('approval_workflow').select('id, document_id, name, graph').eq('org_id', orgId)
  const policy = effectivePolicy(rows ?? [])
  const policyRow = rows?.find((r) => r.document_id === null) ?? null
  if (validate(policy).length) throw createError({ statusCode: 409, statusMessage: 'The approval rules have a problem. An admin can fix them in Settings → Approval rules.' })

  // Only current members who can approve; the rules' settings decide what happens to the proposer
  // and to steps left with nobody (an admin is asked, or the step is skipped)
  const { data: people } = await db.from('org_member').select('user_id, role, display_name').eq('org_id', orgId)
  const names = new Map((people ?? []).map((p) => [p.user_id, p.display_name as string]))
  const stages = route(policy, ctx, {
    nameOf: (id) => names.get(id),
    canApprove: new Set((people ?? []).filter((p) => p.role !== 'viewer').map((p) => p.user_id)),
    admins: (people ?? []).filter((p) => p.role === 'owner' || p.role === 'admin').map((p) => p.user_id),
  })
  if (!stages.length) throw createError({ statusCode: 409, statusMessage: 'Nobody in this workspace can approve this change under the approval rules. An admin can fix the approvers in Settings.' })
  return {
    stages: stages.map((s) => ({ label: s.label, mode: s.mode, approvers: s.approvers })),
    workflowId: policyRow?.id ?? null,
    selfApproval: (policy.settings ?? DEFAULT_SETTINGS).selfApproval === 'allow',
  }
}

/** Inserts a revision with the next free REV number, retrying if two inserts race for the same one. */
export async function insertRevision(orgId: string, row: Record<string, unknown>): Promise<{ id: string; ref: string }> {
  const db = admin()
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: refs } = await db.from('revision').select('ref').eq('org_id', orgId)
    const next = Math.max(4000, ...(refs ?? []).map((r) => Number(/^REV-(\d+)$/.exec(r.ref)?.[1] ?? 0))) + 1 + attempt
    const { data, error } = await db.from('revision').insert({ ...row, org_id: orgId, ref: `REV-${next}` } as any).select('id, ref').single()
    if (data) return data
    if (error?.code !== 'WRITE_CONFLICT' && error?.code !== '23505') {
      console.warn('[revision] insert failed', error?.code, error?.message)
      throw createError({ statusCode: 500, statusMessage: 'Could not save the change' })
    }
  }
  throw createError({ statusCode: 503, statusMessage: 'Busy saving other changes. Try again.' })
}

/** Creates the approval rows for a routed change. */
export async function insertApprovals(orgId: string, revisionId: string, routed: Routed) {
  const { error } = await admin().from('approval').insert(routed.stages.flatMap((s, n) => s.approvers.map((a) => ({
    org_id: orgId, revision_id: revisionId, stage: n + 1, stage_label: s.label, mode: s.mode, approver_user_id: a,
  }))))
  if (error) {
    console.warn('[approval] insert failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not route the change to its approvers' })
  }
}

type MemberDb = Awaited<ReturnType<typeof member>>['db']

export interface PreparedChange {
  sec: { id: string; body: string; heading: string; number: string }
  doc: { id: string; org_id: string; title: string; number: string; status: string; owner_user_id: string | null; current_version: number; department: { name: string } | null }
  after: string
}

/**
 * Reads a section through the caller's session (RLS confirms it's in their workspace) and checks a
 * proposed change to it can be made: the document isn't archived, the section hasn't changed since
 * the draft was written, and the text actually changes.
 */
export async function prepareSectionChange(db: MemberDb, orgId: string, c: { sectionId: string; after: string; expectBefore?: string }): Promise<PreparedChange> {
  const { data: sec } = await db.from('document_section')
    .select('id, body, heading, number, document_id, document(id, org_id, title, number, status, sync_mode, owner_user_id, current_version, department(name))')
    .eq('id', c.sectionId).maybeSingle()
  const doc = (sec as any)?.document as PreparedChange['doc'] | undefined
  if (!sec || !doc || doc.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That SOP section no longer exists' })
  const where = `${doc.number} ${sec.number ?? ''}`.trim()
  if (doc.status === 'archived') throw createError({ statusCode: 409, statusMessage: `${doc.number} is archived. Restore it before changing it.` })
  if (c.expectBefore !== undefined && c.expectBefore.trim() !== sec.body.trim()) throw createError({ statusCode: 409, statusMessage: `${where} changed after the draft was written. Ask for a new draft.` })
  if (c.after.trim() === sec.body.trim()) throw createError({ statusCode: 400, statusMessage: `The text for ${where} is the same as the current section. Change something first.` })
  return { sec: { id: sec.id, body: sec.body, heading: sec.heading ?? '', number: sec.number ?? '' }, doc, after: c.after }
}

export interface DecisionForChange { id: string; summary: string; confidence: number; impacted_teams: string[]; source: string | null }

/** The decision a change is drafted from; refused while it still needs someone to confirm it */
export async function decisionForChange(db: MemberDb, orgId: string, decisionId: string): Promise<DecisionForChange> {
  const { data } = await db.from('decision').select('id, ref, summary, confidence, impacted_teams, status, org_id, kind, authority, confirmed_at, conversation(source)').eq('id', decisionId).maybeSingle()
  if (!data || data.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That decision no longer exists' })
  if (data.status === 'dismissed') throw createError({ statusCode: 409, statusMessage: `${data.ref} was dismissed. Restore it before drafting from it.` })
  if (!readyToDraft({ kind: data.kind as DecisionKind, authority: data.authority as AuthorityStatus, confirmedAt: data.confirmed_at })) {
    throw createError({ statusCode: 409, statusMessage: data.kind === 'decision' ? `${data.ref} needs confirming first: the person who made it isn’t allowed to under the decision authority rules.` : `${data.ref} is a ${data.kind}, not a decision yet.` })
  }
  return { id: data.id, summary: data.summary, confidence: Number(data.confidence), impacted_teams: data.impacted_teams ?? [], source: (data as any).conversation?.source ?? null }
}

/** Routes a prepared change through the approval rules and saves it with its approvals. */
export async function proposeSectionChange(
  who: { userId: string },
  orgId: string,
  p: PreparedChange,
  meta: { title: string; rationale: string; changeType: ChangeType; effectiveOn: string | null; decision: DecisionForChange | null; teams?: string[]; changeSetId?: string },
): Promise<{ id: string; ref: string; stages: Routed['stages'] }> {
  const team = p.doc.department?.name ?? null
  const ctx: RoutingContext = {
    documentId: p.doc.id,
    documentOwnerId: p.doc.owner_user_id,
    impactedTeams: meta.teams ?? meta.decision?.impacted_teams ?? (team ? [team] : []),
    text: [meta.decision?.summary, meta.title, meta.rationale, p.after].filter(Boolean).join('\n'),
    confidence: meta.decision?.confidence ?? 1,
    source: meta.decision ? changeSource(meta.decision.source) : 'person',
    changeType: meta.changeType,
    proposerId: who.userId,
  }
  const routed = await routeChange(orgId, ctx)
  const rev = await insertRevision(orgId, {
    title: meta.title, decision_id: meta.decision?.id ?? null, document_id: p.doc.id, section_id: p.sec.id,
    base_version: p.doc.current_version, before: p.sec.body, after: p.after, rationale: meta.rationale, workflow_id: routed.workflowId, proposed_by: who.userId,
    change_type: meta.changeType, effective_on: meta.effectiveOn, self_approval: routed.selfApproval, change_set_id: meta.changeSetId ?? null,
  })
  try {
    await insertApprovals(orgId, rev.id, routed)
  } catch (e) {
    await admin().from('revision').delete().eq('id', rev.id)
    throw e
  }
  return { ...rev, stages: routed.stages }
}
