import type { H3Event } from 'h3'
import { z } from 'zod'
import { EXPLANATION_MAX, MAX_OPTIONS, MAX_QUESTIONS, OPTION_MAX, PROMPT_MAX, correctAnswer, isReady, isRight, type AttemptQuestion, type Quiz, type QuizAnswer, type QuizQuestion, type QuizResult } from '#shared/quiz'
import { attemptsLeft } from '#shared/training'

export const QuestionInput = z.object({
  id: z.string().uuid(),
  kind: z.enum(['single', 'multiple', 'true_false', 'order']),
  prompt: z.string().max(PROMPT_MAX, `Keep each question under ${PROMPT_MAX.toLocaleString('en-US')} characters`),
  options: z.array(z.object({
    id: z.string().min(1).max(64),
    text: z.string().max(OPTION_MAX, `Keep each answer under ${OPTION_MAX} characters`),
    correct: z.boolean(),
  })).max(MAX_OPTIONS, `A question has at most ${MAX_OPTIONS} answers`),
  explanation: z.string().max(EXPLANATION_MAX, `Keep each explanation under ${EXPLANATION_MAX.toLocaleString('en-US')} characters`),
  sectionId: z.string().uuid().nullable(),
  drafted: z.boolean(),
})
export const QuestionsInput = z.array(QuestionInput).max(MAX_QUESTIONS, `A quiz has at most ${MAX_QUESTIONS} questions`)

type QuizRow = {
  id: string; org_id: string; training_id: string; document_id: string; status: 'draft' | 'published'; pass_mark: number; draw_count: number | null
  shuffle: boolean; show_answers: boolean; max_attempts: number | null; published_at: string | null; updated_at: string
  training_question?: { id: string; kind: QuizQuestion['kind']; prompt: string; options: QuizQuestion['options']; explanation: string; section_id: string | null; drafted: boolean; position: number }[]
}

export function toQuiz(r: QuizRow): Quiz {
  return {
    id: r.id, trainingId: r.training_id, documentId: r.document_id, status: r.status, passMark: r.pass_mark, drawCount: r.draw_count,
    shuffle: r.shuffle, showAnswers: r.show_answers, maxAttempts: r.max_attempts, publishedAt: r.published_at, updatedAt: r.updated_at,
    questions: [...(r.training_question ?? [])].sort((a, b) => a.position - b.position)
      .map((q) => ({ id: q.id, kind: q.kind, prompt: q.prompt, options: q.options, explanation: q.explanation, sectionId: q.section_id, drafted: q.drafted })),
  }
}

export async function quizRow(trainingId: string, documentId: string): Promise<(QuizRow & { org_id: string }) | null> {
  const { data, error } = await admin().from('training_quiz').select('*, training_question(*)').eq('training_id', trainingId).eq('document_id', documentId).maybeSingle()
  if (error) {
    console.warn('[quiz] read failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Couldn’t read the quiz' })
  }
  return data as QuizRow | null
}

/** The document, which has to be one of the training's own */
export async function stepDocument(trainingId: string, documentId: string) {
  const { data } = await admin().from('training_step')
    .select('document(id, org_id, number, title, status, current_version, requires_acknowledgment)')
    .eq('training_id', trainingId).eq('document_id', documentId).maybeSingle()
  const doc = (data as any)?.document as { id: string; org_id: string; number: string; title: string; status: string; current_version: number; requires_acknowledgment: boolean } | undefined
  if (!doc) throw createError({ statusCode: 404, statusMessage: 'That document isn’t part of this training' })
  return doc
}

/** Its questions become exactly these, in this order; a section that isn't the document's is dropped */
export async function writeQuestions(quiz: { id: string; org_id: string; document_id: string }, questions: QuizQuestion[]) {
  const db = admin()
  const sectionIds = [...new Set(questions.map((q) => q.sectionId).filter((s): s is string => !!s))]
  const { data: sections } = sectionIds.length ? await db.from('document_section').select('id').eq('document_id', quiz.document_id).in('id', sectionIds) : { data: [] }
  const known = new Set((sections ?? []).map((s) => s.id))
  const ids = questions.map((q) => q.id)
  if (new Set(ids).size !== ids.length) throw createError({ statusCode: 400, statusMessage: 'Each question needs its own id' })
  const { data: elsewhere } = ids.length ? await db.from('training_question').select('id').in('id', ids).neq('quiz_id', quiz.id).limit(1) : { data: [] }
  if (elsewhere?.length) throw createError({ statusCode: 400, statusMessage: 'Each question needs its own id' })
  const gone = db.from('training_question').delete().eq('quiz_id', quiz.id)
  const { error: dropped } = ids.length ? await gone.not('id', 'in', `(${ids.join(',')})`) : await gone
  const { error: saved } = dropped || !ids.length ? { error: dropped } : await db.from('training_question').upsert(questions.map((q, position) => ({
    id: q.id, org_id: quiz.org_id, quiz_id: quiz.id, position, kind: q.kind, prompt: q.prompt, options: q.options as any,
    explanation: q.explanation, section_id: q.sectionId && known.has(q.sectionId) ? q.sectionId : null, drafted: q.drafted,
  })), { onConflict: 'id' })
  const { error: counted } = dropped || saved ? { error: null } : await db.from('training_quiz')
    .update({ question_count: questions.length, ready_count: questions.filter(isReady).length, updated_at: new Date().toISOString() }).eq('id', quiz.id)
  const failed = dropped ?? saved ?? counted
  if (failed) {
    console.warn('[quiz] questions failed', failed.code, failed.message)
    throw createError({ statusCode: 500, statusMessage: 'Couldn’t save the questions' })
  }
}

/** What a trainee sees once they've submitted: the right answers and explanations only when the quiz shows them */
export function resultOf(
  attempt: { id: string; score: number; passed: boolean; submitted_at: string },
  sheet: { questions: AttemptQuestion[]; answers: Record<string, QuizAnswer> | null },
  quiz: { pass_mark: number; show_answers: boolean },
): QuizResult {
  const answers = sheet.answers ?? {}
  return {
    attemptId: attempt.id, score: attempt.score, passed: attempt.passed, passMark: quiz.pass_mark, submittedAt: attempt.submitted_at,
    questions: quiz.show_answers
      ? sheet.questions.map(({ question: q, shown }) => ({
          id: q.id, kind: q.kind, prompt: q.prompt,
          options: shown.map((id) => q.options.find((o) => o.id === id)!).map((o) => ({ id: o.id, text: o.text })),
          answer: answers[q.id] ?? null, right: isRight(q, answers[q.id]), correct: correctAnswer(q), explanation: q.explanation || undefined,
        }))
      : null,
  }
}

/** Someone taking the quiz: assigned the training, which is open, with the document's quiz published */
export async function quizTaker(event: H3Event, documentId: string) {
  const { who, training, orgId } = await trainingFor(event, 'member')
  if (training.status !== 'published') throw createError({ statusCode: 409, statusMessage: 'This training isn’t open' })
  const db = admin()
  const { data: enrolled } = await db.from('training_enrollment').select('id').eq('training_id', training.id).eq('user_id', who.userId).maybeSingle()
  if (!enrolled) throw createError({ statusCode: 403, statusMessage: 'This training isn’t assigned to you' })
  const doc = await stepDocument(training.id, documentId)
  if (doc.status !== 'published') throw createError({ statusCode: 409, statusMessage: `${doc.number} is no longer published` })
  const quiz = await quizRow(training.id, doc.id)
  if (!quiz || quiz.status !== 'published') throw createError({ statusCode: 404, statusMessage: `${doc.number} has no quiz in this training` })
  return { who, training, orgId, doc, quiz }
}

/** Read as the training counts it: the current version when the document asks everyone to confirm each one */
export async function hasRead(doc: { id: string; current_version: number; requires_acknowledgment: boolean }, userId: string) {
  let q = admin().from('document_acknowledgment').select('id').eq('document_id', doc.id).eq('user_id', userId)
  if (doc.requires_acknowledgment) q = q.eq('version', doc.current_version)
  const { data } = await q.limit(1)
  return !!data?.length
}

/** Attempts still to use at a quiz with a limit, counting those given since; null when it has none */
export async function attemptsLeftFor(quiz: { id: string; max_attempts: number | null }, userId: string): Promise<number | null> {
  if (quiz.max_attempts == null) return null
  const db = admin()
  const [{ count }, { data: given }] = await Promise.all([
    db.from('training_quiz_attempt').select('id', { count: 'exact', head: true }).eq('quiz_id', quiz.id).eq('user_id', userId).not('submitted_at', 'is', null),
    db.from('training_quiz_allowance').select('attempts').eq('quiz_id', quiz.id).eq('user_id', userId),
  ])
  return attemptsLeft({ maxAttempts: quiz.max_attempts, extra: (given ?? []).reduce((sum, g) => sum + g.attempts, 0) }, count ?? 0)
}
