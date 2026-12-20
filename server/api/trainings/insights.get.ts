import { readAll } from '#shared/utils/read-all'
import { missedQuestions, type TrainingInsights } from '#shared/training'
import type { AttemptQuestion, QuizAnswer } from '#shared/quiz'

/** Quiz figures for Reports since a date: the average score and the questions missed most. Each reader sees the attempts they may. */
export default defineEventHandler(async (event): Promise<TrainingInsights> => {
  const q = getQuery(event)
  const who = await member(event, q.orgId, 'editor')
  const orgId = String(q.orgId)
  const since = typeof q.since === 'string' && !Number.isNaN(Date.parse(q.since)) ? new Date(q.since).toISOString() : null
  if (!since) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })

  type Row = { id: string; score: number; training_id: string; document_id: string; training_quiz_sheet: { questions: AttemptQuestion[]; answers: Record<string, QuizAnswer> | null } | null }
  const { data, error } = await readAll<Row>((from, to) => who.db.from('training_quiz_attempt')
    .select('id, score, training_id, document_id, training_quiz_sheet(questions, answers)')
    .eq('org_id', orgId).not('submitted_at', 'is', null).gte('submitted_at', since)
    .order('submitted_at').order('id').range(from, to) as any)
  if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t load the reports' })
  const attempts = data ?? []

  const missed = missedQuestions(attempts.flatMap((a) => (a.training_quiz_sheet ? [{ trainingId: a.training_id, documentId: a.document_id, ...a.training_quiz_sheet }] : [])))
  const docIds = [...new Set(missed.map((m) => m.documentId))]
  const trainingIds = [...new Set(missed.map((m) => m.trainingId))]
  const [{ data: docs }, { data: trainings }] = await Promise.all([
    docIds.length ? who.db.from('document').select('id, number, title').in('id', docIds) : Promise.resolve({ data: [] as { id: string; number: string; title: string }[] }),
    trainingIds.length ? who.db.from('training').select('id, title').in('id', trainingIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
  ])
  const doc = new Map((docs ?? []).map((d) => [d.id, d]))
  const training = new Map((trainings ?? []).map((t) => [t.id, t.title]))

  return {
    attempts: attempts.length,
    averageScore: attempts.length ? Math.round(attempts.reduce((s, a) => s + a.score, 0) / attempts.length) : null,
    missed: missed.filter((m) => doc.has(m.documentId) && training.has(m.trainingId)).slice(0, 10).map((m) => ({
      ...m, documentNumber: doc.get(m.documentId)!.number, documentTitle: doc.get(m.documentId)!.title, trainingTitle: training.get(m.trainingId)!,
    })),
  }
})
