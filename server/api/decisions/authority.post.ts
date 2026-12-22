import { z } from 'zod'
import { AuthorityRulesSchema, validateAuthority, type AuthorityRule } from '#shared/authority'
import { recheckOpenDecisions } from '../../services/intelligence/workspace'

const Body = z.object({ orgId: z.string().uuid(), rules: z.array(z.unknown()).max(50) })

/**
 * Saves the workspace's decision authority rules (owners and admins), then checks every decision
 * still waiting on someone against them again, so the list reflects the rules in force.
 * Confirmed and dismissed decisions, and ones already drafted, keep what they have.
 * A locked workspace (the shared demo) keeps its rules: this refuses to save them.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const who = await member(event, parsed.data.orgId, 'admin')
  await assertRulesUnlocked(parsed.data.orgId)
  const rules = AuthorityRulesSchema.safeParse(parsed.data.rules)
  if (!rules.success) throw createError({ statusCode: 400, statusMessage: rules.error.issues[0]?.message ?? 'The rules are not valid' })
  const issues = validateAuthority(rules.data as AuthorityRule[])
  if (issues.length) throw createError({ statusCode: 400, statusMessage: issues[0] })

  const db = admin()
  const { data: before } = await db.from('decision_authority').select('rules').eq('org_id', parsed.data.orgId).maybeSingle()
  const { error } = await db.from('decision_authority').upsert({ org_id: parsed.data.orgId, rules: rules.data as any, updated_by: who.userId, updated_at: new Date().toISOString() }, { onConflict: 'org_id' })
  if (error) {
    console.warn('[authority] save failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the rules' })
  }

  // Check open decisions again under the new rules
  const { rechecked, changed } = await recheckOpenDecisions(parsed.data.orgId)
  await auditAs(who, parsed.data.orgId, 'decision_authority.updated', { type: 'decision_authority', id: parsed.data.orgId, label: 'Decision authority' },
    { rules: rules.data.length, previously: Array.isArray(before?.rules) ? before.rules.length : 0, rechecked, changed })
  return { ok: true, rechecked, changed }
})
