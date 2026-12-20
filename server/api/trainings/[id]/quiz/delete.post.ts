import { z } from 'zod'

const Body = z.object({ orgId: z.string().uuid(), documentId: z.string().uuid() })

/** Only one nobody has taken: scores are training records */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, training, orgId } = await trainingFor(event, 'manage')
  const doc = await stepDocument(training.id, parsed.data.documentId)
  const quiz = await quizRow(training.id, doc.id)
  if (!quiz) return { ok: true }
  const db = admin()
  const { count } = await db.from('training_quiz_attempt').select('id', { count: 'exact', head: true }).eq('quiz_id', quiz.id)
  if (count) throw createError({ statusCode: 409, statusMessage: 'People have taken this quiz, so it’s kept with their scores. Unpublish it instead.' })
  const { error } = await db.from('training_quiz').delete().eq('id', quiz.id)
  if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t delete the quiz' })
  await auditAs(who, orgId, 'training.quiz_deleted', trainingTarget(training), { document: doc.number })
  return { ok: true }
})
