import { z } from 'zod'
import { isCalendarDay } from '#shared/utils/calendar-day'

const Body = z.object({
  orgId: z.string().uuid(),
  decisionId: z.string().uuid().optional(),
  title: z.string().trim().min(3, 'Say what’s changing in a few words').max(140),
  rationale: z.string().trim().max(2000).default(''),
  changeType: z.enum(['policy', 'procedure', 'contact', 'wording'], { message: 'Choose what kind of change this is' }),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date for when it takes effect')
    .refine((v) => isCalendarDay(v) && v >= '2000-01-01' && v <= '2099-12-31', 'Pick a real date for when it takes effect')
    .nullish(),
  teams: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  items: z.array(z.object({
    sectionId: z.string().uuid(),
    after: z.string().max(50_000),
    /** The section text the draft was written against; refused if the section has changed since */
    expectBefore: z.string().max(50_000).optional(),
  })).min(2, 'A change request across documents needs at least two changes').max(12, 'At most 12 changes in one change request'),
})

/**
 * Proposes changes to several SOP sections as one change request (CR-…). Each change is routed
 * through the approval rules for its own document; none is published until all are approved, and
 * then all publish together (rejecting one rejects the request). Everything is checked before
 * anything is created, and a failure part-way removes what was created.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')
  if (new Set(b.items.map((i) => i.sectionId)).size !== b.items.length) throw createError({ statusCode: 400, statusMessage: 'Each section can appear once in a change request' })

  const decision = b.decisionId ? await decisionForChange(who.db, b.orgId, b.decisionId) : null
  const prepared = []
  for (const item of b.items) prepared.push(await prepareSectionChange(who.db, b.orgId, item))

  const db = admin()
  const set = await insertChangeSet(b.orgId, { title: b.title, rationale: b.rationale, decision_id: decision?.id ?? null, effective_on: b.effectiveOn ?? null, created_by: who.userId })
  const created: { id: string; ref: string; document: string }[] = []
  try {
    for (const p of prepared) {
      const rev = await proposeSectionChange(who, b.orgId, p, {
        title: b.title, rationale: b.rationale, changeType: b.changeType, effectiveOn: b.effectiveOn ?? null, decision, teams: b.teams, changeSetId: set.id,
      })
      created.push({ id: rev.id, ref: rev.ref, document: p.doc.number })
    }
  } catch (e) {
    if (created.length) await db.from('revision').delete().in('id', created.map((c) => c.id))
    await db.from('change_set').delete().eq('id', set.id)
    throw e
  }
  if (decision) await db.from('decision').update({ status: 'drafted' }).eq('id', decision.id)
  await auditAs(who, b.orgId, 'change_set.proposed', { type: 'change_set', id: set.ref, label: b.title }, {
    documents: [...new Set(created.map((c) => c.document))], changes: created.map((c) => c.ref), ...(b.effectiveOn ? { takes_effect: b.effectiveOn } : {}),
  })
  return { ref: set.ref, revisions: created.map((c) => c.ref) }
})

/** Inserts a change request with the next free CR number, retrying if two inserts race for the same one. */
async function insertChangeSet(orgId: string, row: { title: string; rationale: string; decision_id: string | null; effective_on: string | null; created_by: string }) {
  const db = admin()
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: refs } = await db.from('change_set').select('ref').eq('org_id', orgId)
    const next = Math.max(100, ...(refs ?? []).map((r) => Number(/^CR-(\d+)$/.exec(r.ref)?.[1] ?? 0))) + 1 + attempt
    const { data, error } = await db.from('change_set').insert({ ...row, org_id: orgId, ref: `CR-${next}` }).select('id, ref').single()
    if (data) return data
    if (error?.code !== 'WRITE_CONFLICT' && error?.code !== '23505') {
      console.warn('[change set] insert failed', error?.code, error?.message)
      throw createError({ statusCode: 500, statusMessage: 'Could not save the change request' })
    }
  }
  throw createError({ statusCode: 503, statusMessage: 'Busy saving other changes. Try again.' })
}
