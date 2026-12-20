import { z } from 'zod'
import { MAX_ATTEMPTS, MAX_QUESTIONS, isReady } from '#shared/quiz'

const Body = z.object({
  orgId: z.string().uuid(),
  documentId: z.string().uuid(),
  passMark: z.number().int().min(1, 'The pass mark is at least 1%').max(100, 'The pass mark is at most 100%').optional(),
  drawCount: z.number().int().min(1, 'Show at least one question').max(MAX_QUESTIONS).nullable().optional(),
  shuffle: z.boolean().optional(),
  showAnswers: z.boolean().optional(),
  maxAttempts: z.number().int().min(1, 'Allow at least one attempt').max(MAX_ATTEMPTS, `Allow at most ${MAX_ATTEMPTS} attempts`).nullable().optional(),
  questions: QuestionsInput.optional(),
})

/** Saved as it's edited; the first save makes the quiz, as a draft */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'Restore the training before changing it' })
  const doc = await stepDocument(training.id, b.documentId)
  const db = admin()

  let quiz = await quizRow(training.id, doc.id)
  if (!quiz) {
    const { error } = await db.from('training_quiz').insert({ org_id: orgId, training_id: training.id, document_id: doc.id, created_by: who.userId })
    if (error && error.code !== '23505') {
      console.warn('[quiz] create failed', error.code, error.message)
      throw createError({ statusCode: 500, statusMessage: 'Couldn’t start the quiz' })
    }
    quiz = (await quizRow(training.id, doc.id))!
  }

  const patch: Record<string, unknown> = {}
  if (b.passMark !== undefined) patch.pass_mark = b.passMark
  if (b.drawCount !== undefined) patch.draw_count = b.drawCount
  if (b.shuffle !== undefined) patch.shuffle = b.shuffle
  if (b.showAnswers !== undefined) patch.show_answers = b.showAnswers
  if (b.maxAttempts !== undefined) patch.max_attempts = b.maxAttempts
  if (Object.keys(patch).length) {
    const { error } = await db.from('training_quiz').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', quiz.id)
    if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t save the quiz’s settings' })
  }
  if (b.questions) {
    if (quiz.status === 'published' && !b.questions.some(isReady)) {
      throw createError({ statusCode: 409, statusMessage: 'A published quiz needs at least one finished question. Unpublish it to start again.' })
    }
    await writeQuestions(quiz, b.questions)
  }
  return { quiz: toQuiz((await quizRow(training.id, doc.id))!) }
})
