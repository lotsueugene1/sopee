import { z } from 'zod'
import { TITLE_MAX } from '#shared/training'

const Body = z.object({
  orgId: z.string().uuid(),
  title: z.string().trim().min(1, 'Give the training a title').max(TITLE_MAX, `Keep the title under ${TITLE_MAX} characters`),
})

/** A draft, owned by whoever starts it: nobody is assigned until it's published */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const { orgId, title } = parsed.data
  const who = await member(event, orgId, 'editor')
  const { data, error } = await admin().from('training').insert({ org_id: orgId, title, owner_user_id: who.userId, created_by: who.userId }).select('id').single()
  if (error) {
    console.warn('[training] create failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not create the training' })
  }
  await auditAs(who, orgId, 'training.created', trainingTarget({ id: data.id, title }))
  return { id: data.id as string }
})
