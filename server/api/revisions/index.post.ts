import { z } from 'zod'
import { isCalendarDay } from '#shared/utils/calendar-day'

const Body = z.object({
  orgId: z.string().uuid(),
  sectionId: z.string().uuid(),
  title: z.string().trim().min(3, 'Say what’s changing in a few words').max(140),
  rationale: z.string().trim().max(2000).default(''),
  after: z.string().max(50_000),
  decisionId: z.string().uuid().optional(),
  teams: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  changeType: z.enum(['policy', 'procedure', 'contact', 'wording'], { message: 'Choose what kind of change this is' }),
  /** When it takes effect, if not on the day it's published */
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date for when it takes effect')
    .refine((v) => isCalendarDay(v) && v >= '2000-01-01' && v <= '2099-12-31', 'Pick a real date for when it takes effect')
    .nullish(),
  /** Where it was drafted: the assistant's drafts are marked as such in the audit log */
  via: z.enum(['assistant']).optional(),
  /** The section text the change was written against; refused if the section has changed since */
  expectBefore: z.string().max(50_000).optional(),
})

/**
 * Proposes a change to one SOP section and routes it through the workspace's approval rules
 * (first matching rule, else the default). The server picks the approvers, so nobody can skip a
 * step by crafting a request; browsers can't insert revisions or approvals themselves.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')

  const p = await prepareSectionChange(who.db, b.orgId, { sectionId: b.sectionId, after: b.after, expectBefore: b.expectBefore })
  const decision = b.decisionId ? await decisionForChange(who.db, b.orgId, b.decisionId) : null
  const rev = await proposeSectionChange(who, b.orgId, p, {
    title: b.title, rationale: b.rationale, changeType: b.changeType, effectiveOn: b.effectiveOn ?? null, decision, teams: b.teams,
  })
  const stages = rev.stages
  if (decision) await admin().from('decision').update({ status: 'drafted' }).eq('id', decision.id)
  await auditAs(who, b.orgId, 'revision.proposed', { type: 'revision', id: rev.ref, label: b.title }, { document: p.doc.title, section: `${p.sec.number} ${p.sec.heading}`.trim(), stages: stages.length, ...(b.effectiveOn ? { takes_effect: b.effectiveOn } : {}), ...(b.via ? { via: b.via } : {}) })

  return { ref: rev.ref, stages: stages.map((s) => ({ label: s.label, mode: s.mode, approvers: s.approvers })) }
})
