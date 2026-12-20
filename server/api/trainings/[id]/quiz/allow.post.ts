import { z } from 'zod'

const Body = z.object({ orgId: z.string().uuid(), documentId: z.string().uuid(), userId: z.string().min(1).max(64), attempts: z.number().int().min(1).max(5) })

/** More attempts at a quiz for one person who has used theirs, from whoever manages the training */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, training, orgId } = await trainingFor(event, 'manage')
  const b = parsed.data
  const doc = await stepDocument(training.id, b.documentId)
  const quiz = await quizRow(training.id, doc.id)
  if (!quiz || quiz.status !== 'published') throw createError({ statusCode: 404, statusMessage: `${doc.number} has no quiz in this training` })
  if (quiz.max_attempts == null) throw createError({ statusCode: 409, statusMessage: 'This quiz has no limit on attempts' })
  const db = admin()
  const { data: enrolled } = await db.from('training_enrollment').select('id').eq('training_id', training.id).eq('user_id', b.userId).maybeSingle()
  if (!enrolled) throw createError({ statusCode: 404, statusMessage: 'This training isn’t assigned to them' })
  const { error } = await db.from('training_quiz_allowance').insert({ org_id: orgId, quiz_id: quiz.id, user_id: b.userId, attempts: b.attempts, granted_by: who.userId })
  if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t give the attempts' })
  const { data: person } = await db.from('org_member').select('display_name').eq('org_id', orgId).eq('user_id', b.userId).maybeSingle()
  await auditAs(who, orgId, 'training.quiz_attempts_given', trainingTarget(training), { document: doc.number, person: person?.display_name ?? null, attempts: b.attempts })
  return { ok: true }
})
