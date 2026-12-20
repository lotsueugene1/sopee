import { z } from 'zod'

const Body = z.object({ orgId: z.string().uuid() })

/**
 * Reminds everyone in the workspace of what's still waiting on them now, instead of on the next
 * weekday morning (owners and admins). The workspace's interval still counts: nobody hears again
 * sooner than it allows, so pressing it twice tells nobody twice. Reminders set to never send nothing.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { orgId } = parsed.data
  const who = await member(event, orgId, 'admin')

  const db = admin()
  const { data: org } = await db.from('organization').select('name, reminder_days').eq('id', orgId).single()
  if (!org?.reminder_days) throw createError({ statusCode: 409, statusMessage: 'Reminders are turned off for this workspace. Choose how often to send them first.' })

  // Reviews that came due since the last run are told first, so their owners are reminded of them too
  await db.rpc('notify_reviews_due', { p_org: orgId })
  const { data: reminded, error } = await db.rpc('send_reminders', { p_org: orgId, p_force: true })
  if (error) {
    console.warn('[notifications] reminders failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not send the reminders' })
  }
  await auditAs(who, orgId, 'reminders.sent', { type: 'organization', id: orgId, label: org.name }, { reminded: reminded ?? 0 })
  return { reminded: reminded ?? 0 }
})
