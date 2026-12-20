import { z } from 'zod'

const Body = z.object({ orgId: z.string().uuid(), documentId: z.string().uuid() })

/** Back to a draft: the document is done once it's read, and the scores so far are kept */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const { who, training, orgId } = await trainingFor(event, 'manage')
  const doc = await stepDocument(training.id, parsed.data.documentId)
  const quiz = await quizRow(training.id, doc.id)
  if (!quiz) throw createError({ statusCode: 404, statusMessage: 'That quiz no longer exists' })
  const { error } = await admin().from('training_quiz').update({ status: 'draft', updated_at: new Date().toISOString() }).eq('id', quiz.id)
  if (error) throw createError({ statusCode: 500, statusMessage: 'Couldn’t unpublish the quiz' })
  await auditAs(who, orgId, 'training.quiz_unpublished', trainingTarget(training), { document: doc.number })
  return { ok: true }
})
