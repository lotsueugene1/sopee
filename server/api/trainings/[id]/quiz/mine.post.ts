import { z } from 'zod'
import { forTrainee, type AttemptQuestion, type MyQuiz, type QuizAnswer } from '#shared/quiz'

const Body = z.object({ orgId: z.string().uuid(), documentId: z.string().uuid() })

/** The reader's own attempts, the last one's results, and one still open */
export default defineEventHandler(async (event): Promise<MyQuiz> => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, quiz } = await quizTaker(event, parsed.data.documentId)
  const { data } = await admin().from('training_quiz_attempt')
    .select('id, submitted_at, score, passed, training_quiz_sheet(questions, answers)')
    .eq('quiz_id', quiz.id).eq('user_id', who.userId).order('started_at', { ascending: false })
  const rows = (data ?? []) as unknown as { id: string; submitted_at: string | null; score: number | null; passed: boolean | null; training_quiz_sheet: { questions: AttemptQuestion[]; answers: Record<string, QuizAnswer> | null } | null }[]
  const done = rows.filter((r) => r.submitted_at)
  const open = rows.find((r) => !r.submitted_at && r.training_quiz_sheet)
  const last = done[0]
  return {
    attempts: done.map((r) => ({ id: r.id, submittedAt: r.submitted_at!, score: r.score!, passed: r.passed! })),
    left: await attemptsLeftFor(quiz, who.userId),
    last: last?.training_quiz_sheet ? resultOf({ id: last.id, score: last.score!, passed: last.passed!, submitted_at: last.submitted_at! }, last.training_quiz_sheet, quiz) : null,
    open: open ? { attemptId: open.id, questions: open.training_quiz_sheet!.questions.map(forTrainee) } : null,
  }
})
