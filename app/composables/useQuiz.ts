import type { Difficulty, MyQuiz, QuestionKind, Quiz, QuizAnswer, QuizQuestion, QuizResult, QuizSettings, TraineeQuestion } from '#shared/quiz'

export interface QuizDraftAsk { count: number; difficulty: Difficulty; kinds: QuestionKind[]; explanations: boolean }

/** One document's quiz in one training: built by whoever manages the training, taken by whoever is assigned it */
export function useQuiz(trainingId: MaybeRefOrGetter<string>, documentId: MaybeRefOrGetter<string>) {
  const sopee = useSopee()
  async function call<T>(path: string, body: Record<string, unknown>, fallback: string): Promise<{ error: string | null; data?: T }> {
    try {
      return { error: null, data: await api<T>(`/api/trainings/${toValue(trainingId)}/quiz/${path}`, { orgId: sopee.orgId.value, documentId: toValue(documentId), ...body }) }
    } catch (e) {
      return { error: apiError(e, fallback) }
    }
  }

  /** Managers read the questions themselves, through their own session */
  async function load(): Promise<{ quiz: Quiz | null; error: string | null }> {
    const { data, error } = await (await backend()).from('training_quiz')
      .select('id, training_id, document_id, status, pass_mark, draw_count, shuffle, show_answers, max_attempts, published_at, updated_at, training_question(id, kind, prompt, options, explanation, section_id, drafted, position)')
      .eq('training_id', toValue(trainingId)).eq('document_id', toValue(documentId)).maybeSingle()
    if (error) return { quiz: null, error: 'Couldn’t load the quiz.' }
    if (!data) return { quiz: null, error: null }
    const r = data as any
    return {
      error: null,
      quiz: {
        id: r.id, trainingId: r.training_id, documentId: r.document_id, status: r.status, passMark: r.pass_mark, drawCount: r.draw_count,
        shuffle: r.shuffle, showAnswers: r.show_answers, maxAttempts: r.max_attempts, publishedAt: r.published_at, updatedAt: r.updated_at,
        questions: [...(r.training_question ?? [])].sort((a: any, b: any) => a.position - b.position)
          .map((q: any): QuizQuestion => ({ id: q.id, kind: q.kind, prompt: q.prompt, options: q.options, explanation: q.explanation, sectionId: q.section_id, drafted: q.drafted })),
      },
    }
  }

  return {
    load,
    save: (patch: Partial<QuizSettings> & { questions?: QuizQuestion[] }) => call<{ quiz: Quiz }>('save', patch, 'Couldn’t save the quiz.'),
    draft: (ask: QuizDraftAsk) => call<{ quiz: Quiz; added: number }>('draft', { ...ask }, 'Couldn’t draft questions.'),
    publish: () => call('publish', {}, 'Couldn’t publish the quiz.'),
    unpublish: () => call('unpublish', {}, 'Couldn’t unpublish the quiz.'),
    remove: () => call('delete', {}, 'Couldn’t delete the quiz.'),
    mine: () => call<MyQuiz>('mine', {}, 'Couldn’t load the quiz.'),
    start: () => call<{ attemptId: string; questions: TraineeQuestion[] }>('start', {}, 'Couldn’t start the quiz.'),
    submit: (attemptId: string, answers: Record<string, QuizAnswer>) => call<QuizResult>('submit', { attemptId, answers }, 'Couldn’t send your answers.'),
  }
}
