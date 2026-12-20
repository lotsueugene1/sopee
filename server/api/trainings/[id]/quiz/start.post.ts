import { z } from 'zod'
import { forTrainee, questionsForAttempt, type AttemptQuestion } from '#shared/quiz'

const Body = z.object({ orgId: z.string().uuid(), documentId: z.string().uuid() })

/** An attempt that's open carries on with the same questions; a new one draws and orders them afresh */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, training, orgId, doc, quiz } = await quizTaker(event, parsed.data.documentId)
  if (!(await hasRead(doc, who.userId))) throw createError({ statusCode: 409, statusMessage: `Read ${doc.number} to the end and confirm you’ve read it first` })
  const db = admin()

  const { data: open } = await db.from('training_quiz_attempt').select('id, training_quiz_sheet(questions)').eq('quiz_id', quiz.id).eq('user_id', who.userId).is('submitted_at', null).maybeSingle()
  const kept = (open as any)?.training_quiz_sheet?.questions as AttemptQuestion[] | undefined
  if (open && kept) return { attemptId: open.id, questions: kept.map(forTrainee) }

  if ((await attemptsLeftFor(quiz, who.userId)) === 0) throw createError({ statusCode: 409, statusMessage: 'You’ve used every attempt at this quiz. Whoever manages the training can give you more.' })
  const questions = questionsForAttempt(toQuiz(quiz))
  if (!questions.length) throw createError({ statusCode: 409, statusMessage: 'This quiz has no finished questions yet' })
  const { data: attempt, error } = await db.from('training_quiz_attempt')
    .insert({ org_id: orgId, quiz_id: quiz.id, training_id: training.id, document_id: doc.id, user_id: who.userId, document_version: doc.current_version })
    .select('id').single()
  if (error?.code === '23505') throw createError({ statusCode: 409, statusMessage: 'This quiz is already open in another tab. Reload to carry on.' })
  if (error || !attempt) throw createError({ statusCode: 500, statusMessage: 'Couldn’t start the quiz' })
  const { error: sheet } = await db.from('training_quiz_sheet').insert({ attempt_id: attempt.id, org_id: orgId, questions: questions as any })
  if (sheet) {
    await db.from('training_quiz_attempt').delete().eq('id', attempt.id)
    throw createError({ statusCode: 500, statusMessage: 'Couldn’t start the quiz' })
  }
  return { attemptId: attempt.id, questions: questions.map(forTrainee) }
})
