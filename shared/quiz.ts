export type QuestionKind = 'single' | 'multiple' | 'true_false' | 'order'
export type QuizStatus = 'draft' | 'published'
export type Difficulty = 'easy' | 'medium' | 'hard'

export interface QuizOption { id: string; text: string; correct: boolean }
export interface QuizQuestion {
  id: string
  kind: QuestionKind
  prompt: string
  /** For "put in order", the answers in their right order */
  options: QuizOption[]
  explanation: string
  sectionId: string | null
  /** Drafted by Sopee Agent and not yet kept by a person */
  drafted: boolean
}
/** maxAttempts: null for no limit */
export interface QuizSettings { passMark: number; drawCount: number | null; shuffle: boolean; showAnswers: boolean; maxAttempts: number | null }
export interface Quiz extends QuizSettings {
  id: string
  trainingId: string
  documentId: string
  status: QuizStatus
  questions: QuizQuestion[]
  publishedAt: string | null
  updatedAt: string
}

/** A step's quiz as the training page shows it */
export interface StepQuiz { id: string; status: QuizStatus; questions: number; passMark: number; drawCount: number | null }

/** One answer: an option's id, several for multiple choice, or all of them in order */
export type QuizAnswer = string | string[]

/** A question as a trainee gets it: never which answers are right */
export interface TraineeQuestion { id: string; kind: QuestionKind; prompt: string; options: { id: string; text: string }[] }

export interface QuizResult {
  attemptId: string
  score: number
  passed: boolean
  passMark: number
  submittedAt: string
  /** Only when the quiz shows the right answers after submitting */
  questions: {
    id: string
    kind: QuestionKind
    prompt: string
    options: { id: string; text: string }[]
    answer: QuizAnswer | null
    right: boolean
    correct?: QuizAnswer
    explanation?: string
  }[] | null
}

export interface MyQuiz {
  attempts: { id: string; submittedAt: string; score: number; passed: boolean }[]
  /** Attempts still to use; null when there's no limit */
  left: number | null
  last: QuizResult | null
  open: { attemptId: string; questions: TraineeQuestion[] } | null
}

export const QUESTION_KINDS: Record<QuestionKind, { label: string; hint: string }> = {
  single: { label: 'Single choice', hint: 'One right answer' },
  multiple: { label: 'Multiple choice', hint: 'One or more right answers' },
  true_false: { label: 'True or false', hint: 'A statement that’s true or false' },
  order: { label: 'Put in order', hint: 'Steps to put in the right order' },
}

export const DIFFICULTY: Record<Difficulty, { label: string; hint: string }> = {
  easy: { label: 'Easy', hint: 'Recalling and understanding what it says' },
  medium: { label: 'Medium', hint: 'Applying it, including steps that follow one another' },
  hard: { label: 'Hard', hint: 'Situations that take judgement' },
}

export const DEFAULT_PASS_MARK = 80
export const MAX_QUESTIONS = 50
export const MAX_OPTIONS = 10
export const PROMPT_MAX = 1000
export const OPTION_MAX = 300
export const EXPLANATION_MAX = 2000
export const DRAFT_COUNTS = [5, 10, 15, 20, 25] as const
export const MAX_ATTEMPTS = 10

export const trueFalseOptions = (trueIsRight: boolean): QuizOption[] => [
  { id: 'true', text: 'True', correct: trueIsRight },
  { id: 'false', text: 'False', correct: !trueIsRight },
]

/** What keeps a question from being ready, or null: trainees only ever get ready questions */
export function problemOf(q: QuizQuestion): string | null {
  if (q.drafted) return 'Drafted by Sopee Agent: keep it, change it or delete it'
  if (!q.prompt.trim()) return 'Write the question'
  if (q.options.length < 2) return 'Add at least two answers'
  if (q.options.some((o) => !o.text.trim())) return 'Fill in every answer, or remove the empty one'
  const right = q.options.filter((o) => o.correct).length
  if ((q.kind === 'single' || q.kind === 'true_false') && right !== 1) return right ? 'Only one answer can be right' : 'Mark the right answer'
  if (q.kind === 'multiple' && !right) return 'Mark at least one right answer'
  return null
}
export const isReady = (q: QuizQuestion) => !problemOf(q)

/** The right answer in the shape a trainee gives one */
export function correctAnswer(q: Pick<QuizQuestion, 'kind' | 'options'>): QuizAnswer {
  if (q.kind === 'order') return q.options.map((o) => o.id)
  if (q.kind === 'multiple') return q.options.filter((o) => o.correct).map((o) => o.id)
  return q.options.find((o) => o.correct)?.id ?? ''
}

export function isRight(q: Pick<QuizQuestion, 'kind' | 'options'>, answer: QuizAnswer | null | undefined): boolean {
  if (answer == null) return false
  const want = correctAnswer(q)
  if (q.kind === 'order') return Array.isArray(answer) && answer.length === want.length && answer.every((id, i) => id === want[i])
  if (q.kind === 'multiple') {
    if (!Array.isArray(answer)) return false
    const got = new Set(answer)
    return got.size === want.length && (want as string[]).every((id) => got.has(id))
  }
  return answer === want
}

/** Every question counts the same; the score is a whole percent */
export function scoreOf(questions: Pick<QuizQuestion, 'id' | 'kind' | 'options'>[], answers: Record<string, QuizAnswer | null | undefined>) {
  const right = questions.filter((q) => isRight(q, answers[q.id])).length
  return { right, total: questions.length, percent: questions.length ? Math.round((100 * right) / questions.length) : 0 }
}

export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** A question in one attempt: as written, and the order its answers were shown in */
export interface AttemptQuestion { question: QuizQuestion; shown: string[] }

/**
 * The questions one attempt gets: ready ones only, a number drawn at random when the quiz says so, in a shuffled
 * order when it shuffles. "Put in order" answers are always mixed up, or the question would answer itself.
 */
export function questionsForAttempt(quiz: Pick<Quiz, 'questions' | 'drawCount' | 'shuffle'>, random: () => number = Math.random): AttemptQuestion[] {
  const ready = quiz.questions.filter(isReady)
  const drawn = quiz.drawCount && quiz.drawCount < ready.length ? new Set(shuffled(ready, random).slice(0, quiz.drawCount)) : null
  const kept = drawn ? ready.filter((q) => drawn.has(q)) : ready
  return (quiz.shuffle ? shuffled(kept, random) : kept).map((q) => {
    const ids = q.options.map((o) => o.id)
    let shown = ids
    if (q.kind === 'order') {
      for (let n = 0; n < 6 && shown.every((id, i) => id === ids[i]); n++) shown = shuffled(ids, random)
    } else if (q.kind !== 'true_false' && quiz.shuffle) shown = shuffled(ids, random)
    return { question: q, shown }
  })
}

export const forTrainee = ({ question: q, shown }: AttemptQuestion): TraineeQuestion => ({
  id: q.id, kind: q.kind, prompt: q.prompt,
  options: shown.map((id) => q.options.find((o) => o.id === id)!).map((o) => ({ id: o.id, text: o.text })),
})

/** A new question of a kind, keeping what can be kept from the one it replaces */
export function withKind(q: QuizQuestion, kind: QuestionKind, newId: () => string): QuizQuestion {
  if (kind === q.kind) return q
  if (kind === 'true_false') return { ...q, kind, options: trueFalseOptions(q.options.find((o) => o.correct)?.id !== 'false') }
  let options = q.kind === 'true_false' ? [{ id: newId(), text: '', correct: false }, { id: newId(), text: '', correct: false }] : q.options
  if (kind === 'single') {
    const first = options.findIndex((o) => o.correct)
    options = options.map((o, i) => ({ ...o, correct: i === first }))
  }
  if (kind === 'order') options = options.map((o) => ({ ...o, correct: false }))
  return { ...q, kind, options }
}

export function blankQuestion(kind: QuestionKind, newId: () => string): QuizQuestion {
  const options = kind === 'true_false' ? trueFalseOptions(true) : [{ id: newId(), text: '', correct: false }, { id: newId(), text: '', correct: false }]
  return { id: newId(), kind, prompt: '', options, explanation: '', sectionId: null, drafted: false }
}
