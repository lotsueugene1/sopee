import { z } from 'zod'

const Body = z.object({
  orgId: z.string().uuid(),
  name: z.string().trim().min(1, 'Enter your name').max(80, 'Keep your name to 80 characters'),
})

/**
 * Changes the caller's own name: on their account (what they sign in as) and on every workspace
 * they're in, so lists and new sign-offs show it. Sign-offs already given keep the name they were
 * signed with. Each workspace's history records the change.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const who = await member(event, parsed.data.orgId)
  const name = parsed.data.name.replace(/\s+/g, ' ')

  const { data: mine } = await admin().from('org_member').select('org_id').eq('user_id', who.userId)
  await assertMembersUnlocked((mine ?? []).map((m) => m.org_id))

  const { error: authError } = await authAdmin().updateUser({ userId: who.userId, data: { name } })
  if (authError) {
    console.warn('[account] rename failed', authError.code, authError.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not change your name' })
  }
  const db = admin()
  const { data: memberships } = await db.from('org_member').select('org_id, display_name').eq('user_id', who.userId)
  const { error } = await db.from('org_member').update({ display_name: name }).eq('user_id', who.userId)
  if (error) {
    console.warn('[account] member rename failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not change your name' })
  }
  for (const m of memberships ?? []) {
    if (m.display_name === name) continue
    await auditAs({ userId: who.userId, name }, m.org_id, 'member.renamed', { type: 'member', id: who.userId, label: name }, { name: [m.display_name, name] })
  }
  return { ok: true, name }
})
