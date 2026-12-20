import { z } from 'zod'
import { DRAFT_COUNTS, MAX_QUESTIONS } from '#shared/quiz'
import { draftQuiz } from '../../../../services/intelligence/quiz'

const Body = z.object({
  orgId: z.string().uuid(),
  documentId: z.string().uuid(),
  count: z.number().int().refine((n) => (DRAFT_COUNTS as readonly number[]).includes(n), 'Choose how many questions'),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  kinds: z.array(z.enum(['single', 'multiple', 'true_false', 'order'])).min(1, 'Choose at least one type of question'),
  explanations: z.boolean(),
})
const DEADLINE_MS = 50_000
/** Each draft is read and written by the model, so one person drafts this many an hour at most */
const HOURLY_LIMIT = 20

/** Sopee Agent's questions join the quiz marked as drafted, so none reaches a trainee before someone keeps it */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'Restore the training before changing it' })
  const doc = await stepDocument(training.id, b.documentId)
  const db = admin()
  let quiz = await quizRow(training.id, doc.id)
  const have = quiz ? toQuiz(quiz).questions : []
  const room = MAX_QUESTIONS - have.length
  if (room <= 0) throw createError({ statusCode: 409, statusMessage: `A quiz has at most ${MAX_QUESTIONS} questions` })
  const since = new Date(Date.now() - 3_600_000).toISOString()
  const { count: recent } = await db.from('assistant_usage').select('id', { count: 'exact', head: true }).eq('user_id', who.userId).eq('purpose', 'quiz').gte('at', since)
  if ((recent ?? 0) >= HOURLY_LIMIT) throw createError({ statusCode: 429, statusMessage: 'You’ve drafted a lot of questions in the last hour. Try again a little later.' })

  const { data: sections } = await db.from('document_section').select('id, number, heading, body').eq('document_id', doc.id).order('ordinal')
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), DEADLINE_MS)
  let drafted
  try {
    drafted = await draftQuiz(who, orgId, doc, sections ?? [], have.map((q) => q.prompt).filter(Boolean), { ...b, count: Math.min(b.count, room) }, abort.signal)
  } catch (e: any) {
    if (abort.signal.aborted) throw createError({ statusCode: 504, statusMessage: 'Drafting took too long. Try fewer questions.' })
    if (e?.statusCode) throw e
    console.error('[quiz draft]', e?.name, e?.message)
    throw createError({ statusCode: 502, statusMessage: 'Drafting isn’t available right now. Try again in a moment.' })
  } finally {
    clearTimeout(timer)
  }

  if (!quiz) {
    const { error } = await db.from('training_quiz').insert({ org_id: orgId, training_id: training.id, document_id: doc.id, created_by: who.userId })
    if (error && error.code !== '23505') throw createError({ statusCode: 500, statusMessage: 'Couldn’t start the quiz' })
    quiz = (await quizRow(training.id, doc.id))!
  }
  const current = toQuiz(quiz).questions
  await writeQuestions(quiz, [...current, ...drafted].slice(0, MAX_QUESTIONS))
  await auditAs(who, orgId, 'training.quiz_drafted', trainingTarget(training), { document: doc.number, questions: drafted.length, difficulty: b.difficulty })
  return { quiz: toQuiz((await quizRow(training.id, doc.id))!), added: drafted.length }
})
