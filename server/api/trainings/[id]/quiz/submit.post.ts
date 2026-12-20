import { z } from 'zod'
import { scoreOf, type AttemptQuestion } from '#shared/quiz'

const Body = z.object({
  orgId: z.string().uuid(),
  documentId: z.string().uuid(),
  attemptId: z.string().uuid(),
  answers: z.record(z.string(), z.union([z.string().max(64), z.array(z.string().max(64)).max(10)])),
})

/** Marked here, against the questions as the attempt showed them */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const b = parsed.data
  const { who, training, orgId, doc, quiz } = await quizTaker(event, b.documentId)
  const db = admin()
  const { data: attempt } = await db.from('training_quiz_attempt').select('id, user_id, quiz_id, submitted_at, training_quiz_sheet(questions)').eq('id', b.attemptId).maybeSingle()
  const sheet = (attempt as any)?.training_quiz_sheet?.questions as AttemptQuestion[] | undefined
  if (!attempt || attempt.user_id !== who.userId || attempt.quiz_id !== quiz.id || !sheet) throw createError({ statusCode: 404, statusMessage: 'That attempt no longer exists' })
  if (attempt.submitted_at) throw createError({ statusCode: 409, statusMessage: 'These answers were already sent' })

  const asked = new Set(sheet.map((q) => q.question.id))
  const answers = Object.fromEntries(Object.entries(b.answers).filter(([id]) => asked.has(id)))
  const { percent } = scoreOf(sheet.map((q) => q.question), answers)
  const passed = percent >= quiz.pass_mark
  const submittedAt = new Date().toISOString()
  const { data: done } = await db.from('training_quiz_attempt').update({ submitted_at: submittedAt, score: percent, passed })
    .eq('id', attempt.id).is('submitted_at', null).select('id')
  if (!done?.length) throw createError({ statusCode: 409, statusMessage: 'These answers were already sent' })
  await db.from('training_quiz_sheet').update({ answers }).eq('attempt_id', attempt.id)
  await auditAs(who, orgId, 'training.quiz_attempted', trainingTarget(training), { document: doc.number, score: percent, passed, passMark: quiz.pass_mark })
  return resultOf({ id: attempt.id, score: percent, passed, submitted_at: submittedAt }, { questions: sheet, answers }, quiz)
})
