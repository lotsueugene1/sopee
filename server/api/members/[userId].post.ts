import { z } from 'zod'
import { recheckOpenDecisions } from '../../services/intelligence/workspace'

const Body = z.object({
  orgId: z.string().uuid(),
  title: z.string().trim().max(80, 'Keep the job title to 80 characters'),
  team: z.string().trim().max(80),
})

const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * Sets a member's job title and team. Owners and admins only, for anyone in the workspace, the
 * owner and themselves included: decision authority rules can name job titles and teams, so these
 * decide what someone may decide, and members can't set their own. Audited, and open decisions are
 * checked against the rules again afterwards.
 *
 * A team is one of the workspace's departments, or none. A team someone already has that isn't a
 * department (from before departments existed) can be kept, but not given to anyone new.
 */
export default defineEventHandler(async (event) => {
  const userId = getRouterParam(event, 'userId') ?? ''
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'admin')
  if (!userId || userId.length > 128) throw createError({ statusCode: 400, statusMessage: 'Missing member' })
  await assertMembersUnlocked(b.orgId)

  const db = admin()
  const { data: target } = await db.from('org_member').select('user_id, display_name, email, title, team').eq('org_id', b.orgId).eq('user_id', userId).maybeSingle()
  if (!target) throw createError({ statusCode: 404, statusMessage: 'That person isn’t a member of this workspace' })

  let team = ''
  if (b.team) {
    if (norm(b.team) === norm(target.team)) team = target.team
    else {
      const { data: departments } = await db.from('department').select('name').eq('org_id', b.orgId)
      const match = (departments ?? []).find((d) => norm(d.name) === norm(b.team))
      if (!match) throw createError({ statusCode: 400, statusMessage: 'Choose one of the workspace’s departments as the team' })
      team = match.name
    }
  }
  const title = b.title.replace(/\s+/g, ' ')
  const changes: Record<string, [string, string]> = {}
  if (title !== target.title) changes.title = [target.title, title]
  if (team !== target.team) changes.team = [target.team, team]
  if (!Object.keys(changes).length) return { ok: true, changed: false, rechecked: 0, decisionsChanged: 0 }

  const { error } = await db.from('org_member').update({ title, team }).eq('org_id', b.orgId).eq('user_id', userId)
  if (error) {
    console.warn('[members] update failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the change' })
  }
  const { rechecked, changed } = await recheckOpenDecisions(b.orgId)
  await auditAs(who, b.orgId, 'member.updated', { type: 'member', id: userId, label: target.display_name || target.email },
    { ...changes, rechecked, decisions_changed: changed })
  return { ok: true, changed: true, rechecked, decisionsChanged: changed }
})
