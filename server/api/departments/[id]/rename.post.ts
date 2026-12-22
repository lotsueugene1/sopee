import { z } from 'zod'
import { isUuid } from '#shared/utils/ids'
import { recheckOpenDecisions } from '../../../services/intelligence/workspace'

const Body = z.object({ orgId: z.string().uuid(), name: z.string().trim().min(1, 'Name the department').max(80, 'Keep the name to 80 characters') })

/**
 * Renames a department (owners and admins). A department is a team, so the database renames the
 * team everywhere it's matched by name, in one go: members' teams, decisions' affected teams, the
 * decision authority rules and the approval rules. Open decisions are then checked again so their
 * reasons use the new name.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const who = await member(event, parsed.data.orgId, 'admin')
  // Renaming a department renames the team of everyone in it
  await assertMembersUnlocked(parsed.data.orgId)
  if (!isUuid(id)) throw createError({ statusCode: 400, statusMessage: 'Missing department' })

  const db = admin()
  const { data: dep } = await db.from('department').select('id, code, name').eq('id', id).eq('org_id', parsed.data.orgId).maybeSingle()
  if (!dep) throw createError({ statusCode: 404, statusMessage: 'That department isn’t in this workspace' })

  const { data, error } = await db.rpc('rename_department', { p_department: id, p_name: parsed.data.name })
  if (error) {
    if (error.code === '23505') throw createError({ statusCode: 409, statusMessage: 'A department with that name already exists.' })
    if (error.code === '22023') throw createError({ statusCode: 400, statusMessage: 'Name the department in 1 to 80 characters.' })
    console.warn('[departments] rename failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not rename the department.' })
  }
  const r = data as { old: string; new: string; members: number; decisions: number; authority_rules: number; approval_rules: number }
  if (r.old === r.new) return { ok: true, changed: false, ...r }
  const { changed } = await recheckOpenDecisions(parsed.data.orgId)
  await auditAs(who, parsed.data.orgId, 'department.renamed', { type: 'department', id: dep.code, label: r.new },
    { text: `${r.old} → ${r.new}`, members: r.members, decisions: r.decisions, authority_rules: r.authority_rules, approval_rules: r.approval_rules })
  return { ok: true, changed: true, ...r, decisionsRechecked: changed }
})
