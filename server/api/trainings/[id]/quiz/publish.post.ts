import { z } from 'zod'
import { problemOf } from '#shared/quiz'

const Body = z.object({ orgId: z.string().uuid(), documentId: z.string().uuid() })

/** Every question has to be finished, and none left as Sopee Agent drafted it unchecked */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'Restore the training before changing it' })
  const doc = await stepDocument(training.id, parsed.data.documentId)
  const row = await quizRow(training.id, doc.id)
  const quiz = row && toQuiz(row)
  if (!quiz || !quiz.questions.length) throw createError({ statusCode: 409, statusMessage: 'Add a question first' })
  const unfinished = quiz.questions.findIndex((q) => problemOf(q))
  if (unfinished >= 0) throw createError({ statusCode: 409, statusMessage: `Question ${unfinished + 1}: ${problemOf(quiz.questions[unfinished]!)}` })
  if (quiz.status !== 'published') {
    const { error } = await admin().from('training_quiz').update({ status: 'published', published_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', quiz.id)
    if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t publish the quiz' })
  }
  await auditAs(who, orgId, 'training.quiz_published', trainingTarget(training), { document: doc.number, questions: quiz.questions.length, passMark: quiz.passMark })
  return { ok: true }
})
