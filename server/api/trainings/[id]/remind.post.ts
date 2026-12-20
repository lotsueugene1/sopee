import { z } from 'zod'

const Body = z.object({
  orgId: z.string().uuid(),
  userIds: z.array(z.string().min(1).max(64)).min(1).max(500),
  note: z.string().max(500).optional(),
})

/** A reminder from whoever manages the training to people who haven't finished it, at most once a day each */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status !== 'published') throw createError({ statusCode: 409, statusMessage: 'Only a published training can be reminded of' })
  const people = [...new Set(parsed.data.userIds)]
  const note = parsed.data.note?.trim() || undefined
  const { data, error } = await who.db.rpc('remind_training', { p_training: training.id, p_users: people, p_note: note })
  if (error?.code === '42501') throw createError({ statusCode: 403, statusMessage: error.message })
  if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t send the reminders' })
  const reminded = Number(data ?? 0)
  if (reminded) await auditAs(who, orgId, 'training.reminded', trainingTarget(training), { people: reminded, message: !!note })
  return { reminded, asked: people.length }
})
