import { describe, expect, it } from 'vitest'
import { blankQuestion, correctAnswer, forTrainee, isRight, problemOf, questionsForAttempt, scoreOf, withKind, type QuizQuestion } from '../../shared/quiz'

let n = 0
const id = () => `id-${++n}`
const q = (o: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id: id(), kind: 'single', prompt: 'Who approves refunds over $500?', explanation: '', sectionId: null, drafted: false,
  options: [{ id: 'a', text: 'The agent', correct: false }, { id: 'b', text: 'A team lead', correct: true }, { id: 'c', text: 'Finance', correct: false }],
  ...o,
})
/** The same sequence every run */
const seeded = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('a question is ready for trainees', () => {
  it('once a person has kept what Sopee Agent drafted, it has a prompt and two filled answers, and the right ones are marked', () => {
    expect(problemOf(q())).toBeNull()
    expect(problemOf(q({ drafted: true }))).toMatch(/keep it/)
    expect(problemOf(q({ prompt: '  ' }))).toBe('Write the question')
    expect(problemOf(q({ options: [{ id: 'a', text: 'Only', correct: true }] }))).toBe('Add at least two answers')
    expect(problemOf(q({ options: [{ id: 'a', text: 'Yes', correct: true }, { id: 'b', text: ' ', correct: false }] }))).toMatch(/Fill in every answer/)
    expect(problemOf(q({ options: [{ id: 'a', text: 'Yes', correct: false }, { id: 'b', text: 'No', correct: false }] }))).toBe('Mark the right answer')
    expect(problemOf(q({ options: [{ id: 'a', text: 'Yes', correct: true }, { id: 'b', text: 'No', correct: true }] }))).toBe('Only one answer can be right')
    expect(problemOf(q({ kind: 'multiple', options: [{ id: 'a', text: 'Yes', correct: true }, { id: 'b', text: 'No', correct: true }] }))).toBeNull()
    expect(problemOf(q({ kind: 'order', options: [{ id: 'a', text: 'First', correct: false }, { id: 'b', text: 'Then', correct: false }] }))).toBeNull()
  })
})

describe('marking', () => {
  it('needs exactly the right answers: one for single choice, all and only those for multiple, every step in place for order', () => {
    const single = q()
    expect(isRight(single, 'b')).toBe(true)
    expect(isRight(single, 'a')).toBe(false)
    expect(isRight(single, null)).toBe(false)
    const multiple = q({ kind: 'multiple', options: [{ id: 'a', text: 'A', correct: true }, { id: 'b', text: 'B', correct: true }, { id: 'c', text: 'C', correct: false }] })
    expect(isRight(multiple, ['b', 'a'])).toBe(true)
    expect(isRight(multiple, ['a'])).toBe(false)
    expect(isRight(multiple, ['a', 'b', 'c'])).toBe(false)
    const order = q({ kind: 'order', options: ['x', 'y', 'z'].map((i) => ({ id: i, text: i, correct: false })) })
    expect(correctAnswer(order)).toEqual(['x', 'y', 'z'])
    expect(isRight(order, ['x', 'y', 'z'])).toBe(true)
    expect(isRight(order, ['y', 'x', 'z'])).toBe(false)
  })

  it('counts every question the same and rounds to a whole percent', () => {
    const qs = [q(), q(), q()]
    expect(scoreOf(qs, { [qs[0]!.id]: 'b', [qs[1]!.id]: 'b', [qs[2]!.id]: 'a' })).toEqual({ right: 2, total: 3, percent: 67 })
    expect(scoreOf([], {})).toEqual({ right: 0, total: 0, percent: 0 })
  })
})

describe('an attempt', () => {
  it('gets only ready questions, draws the number asked for, and never tells the trainee which answers are right', () => {
    const qs = [q(), q({ drafted: true }), q(), q(), q()]
    const all = questionsForAttempt({ questions: qs, drawCount: null, shuffle: false }, seeded())
    expect(all.map((a) => a.question.id)).toEqual([qs[0], qs[2], qs[3], qs[4]].map((x) => x!.id))
    const drawn = questionsForAttempt({ questions: qs, drawCount: 2, shuffle: false }, seeded())
    expect(drawn).toHaveLength(2)
    expect(drawn.every((a) => a.question.id !== qs[1]!.id)).toBe(true)
    const shown = forTrainee(all[0]!)
    expect(shown.options.every((o) => !('correct' in o))).toBe(true)
  })

  it('always mixes up the steps of a put-in-order question, and keeps True before False', () => {
    const order = q({ kind: 'order', options: ['1', '2', '3', '4'].map((i) => ({ id: i, text: i, correct: false })) })
    const tf = withKind(q(), 'true_false', id)
    for (let s = 1; s < 20; s++) {
      const got = questionsForAttempt({ questions: [order, tf], drawCount: null, shuffle: true }, seeded(s))
      expect(got.find((a) => a.question.kind === 'order')!.shown).not.toEqual(['1', '2', '3', '4'])
      expect(got.find((a) => a.question.kind === 'true_false')!.shown).toEqual(['true', 'false'])
    }
  })
})

describe('changing a question’s type', () => {
  it('keeps the answers it can and leaves one right answer for single choice', () => {
    const multiple = q({ kind: 'multiple', options: [{ id: 'a', text: 'A', correct: true }, { id: 'b', text: 'B', correct: true }] })
    expect(withKind(multiple, 'single', id).options.map((o) => o.correct)).toEqual([true, false])
    expect(withKind(multiple, 'order', id).options.every((o) => !o.correct)).toBe(true)
    expect(withKind(q(), 'true_false', id).options.map((o) => o.text)).toEqual(['True', 'False'])
    expect(blankQuestion('order', id).options).toHaveLength(2)
  })
})
