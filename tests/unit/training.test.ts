import { describe, expect, it } from 'vitest'
import { attemptsLeft, audienceLabel, byUrgency, cellStatus, daysToFinish, dueDaysText, dueState, matrixColumns, median, missedQuestions, nextDue, personStatus, progressText, requiredDone, stepOpen, type MatrixPerson, type Progress, type TrainingStep } from '../../shared/training'
import type { AttemptQuestion } from '../../shared/quiz'

const p = (o: Partial<Progress>): Progress => ({ required: true, assignedAt: '2026-12-01T09:00:00Z', dueOn: null, status: 'not_started', total: 3, done: 0, completedAt: null, ...o })
const step = (id: string, o: { status?: TrainingStep['document']['status']; doneAt?: string | null } = {}): TrainingStep => ({
  id, position: 0, doneAt: o.doneAt ?? null, readAt: o.doneAt ?? null, quiz: null, myQuiz: null,
  document: { id, number: id, title: id, status: o.status ?? 'published', version: 1, docType: 'sop', requiresAcknowledgment: false },
})

describe('when training is due', () => {
  it('is overdue the day after its due date, due soon within 7 days counting today, and neither once finished or with no date', () => {
    expect(dueState(p({ dueOn: '2026-12-18' }), '2026-12-19')).toBe('overdue')
    expect(dueState(p({ dueOn: '2026-12-19' }), '2026-12-19')).toBe('due_soon')
    expect(dueState(p({ dueOn: '2026-12-25' }), '2026-12-19')).toBe('due_soon')
    expect(dueState(p({ dueOn: '2026-12-26' }), '2026-12-19')).toBeNull()
    expect(dueState(p({ dueOn: '2026-12-01', status: 'completed' }), '2026-12-19')).toBeNull()
    expect(dueState(p({}), '2026-12-19')).toBeNull()
  })

  it('lists overdue first, then due soon, then by due date, then the newest assignment, with finished last', () => {
    const rows = [
      p({ assignedAt: '2026-12-02T00:00:00Z' }),
      p({ dueOn: '2027-01-30' }),
      p({ dueOn: '2026-12-21' }),
      p({ dueOn: '2026-12-10', status: 'completed' }),
      p({ dueOn: '2026-12-15', status: 'overdue' }),
      p({ assignedAt: '2026-12-05T00:00:00Z' }),
    ]
    const sorted = [...rows].sort(byUrgency('2026-12-19'))
    expect(sorted.map((r) => r.dueOn ?? r.assignedAt)).toEqual(['2026-12-15', '2026-12-21', '2027-01-30', '2026-12-05T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-10'])
  })
})

describe('reading in order', () => {
  it('opens every document when the order is free', () => {
    expect(stepOpen([step('a'), step('b')], 1, false)).toBe(true)
  })
  it('opens a document once every one before it is read, skipping those no longer published', () => {
    const steps = [step('a', { doneAt: '2026-12-01' }), step('b'), step('c')]
    expect(stepOpen(steps, 1, true)).toBe(true)
    expect(stepOpen(steps, 2, true)).toBe(false)
    expect(stepOpen([step('a', { status: 'archived' }), step('b')], 1, true)).toBe(true)
  })
})

describe('how it reads', () => {
  it('names each kind of assignment', () => {
    expect(audienceLabel({ kind: 'everyone', role: null, department: null, name: null })).toBe('Everyone')
    expect(audienceLabel({ kind: 'role', role: 'viewer', department: null, name: null })).toBe('Viewers')
    expect(audienceLabel({ kind: 'team', role: null, department: 'Support', name: null })).toBe('Support team')
    expect(audienceLabel({ kind: 'person', role: null, department: null, name: 'Linda Park' })).toBe('Linda Park')
    expect(audienceLabel({ kind: 'person', role: null, department: null, name: '' })).toBe('Someone who left')
  })
  it('says the due date and progress', () => {
    expect(dueDaysText(14)).toBe('Due 14 days after it’s assigned')
    expect(dueDaysText(1)).toBe('Due 1 day after it’s assigned')
    expect(dueDaysText(null)).toBe('No due date')
    expect(progressText({ done: 2, total: 5 })).toBe('2 of 5')
  })
})

const person = (cells: Record<string, Progress>, o: Partial<MatrixPerson> = {}): MatrixPerson => ({ userId: 'u', name: 'Ann', role: 'viewer', team: null, joinedAt: '2026-12-01T09:00:00Z', lastActiveAt: null, cells, ...o })

describe('the people-by-trainings grid', () => {
  it('marks a cell by its progress, due soon when it falls within 7 days, and not assigned when it has none', () => {
    expect(cellStatus(undefined, '2026-12-19')).toBe('not_assigned')
    expect(cellStatus(p({ status: 'in_progress', dueOn: '2026-12-22' }), '2026-12-19')).toBe('due_soon')
    expect(cellStatus(p({ status: 'not_started', dueOn: '2027-01-30' }), '2026-12-19')).toBe('not_started')
    expect(cellStatus(p({ status: 'overdue', dueOn: '2026-12-10' }), '2026-12-19')).toBe('overdue')
    expect(cellStatus(p({ status: 'completed', dueOn: '2026-12-20', completedAt: '2026-12-18T10:00:00Z' }), '2026-12-19')).toBe('completed')
  })

  it('counts required training finished, leaving optional out', () => {
    expect(requiredDone(person({ a: p({ status: 'completed' }), b: p({}), c: p({ required: false, status: 'completed' }) }))).toEqual({ done: 1, total: 2 })
    expect(requiredDone(person({}))).toEqual({ done: 0, total: 0 })
  })

  it('says where each person stands: overdue first, done once the required ones are, and when the next is due', () => {
    const today = '2026-12-19'
    expect(personStatus(person({}), today)).toBe('not_assigned')
    expect(personStatus(person({ a: p({ status: 'completed' }), b: p({ required: false, status: 'overdue' }) }), today)).toBe('overdue')
    expect(personStatus(person({ a: p({ status: 'completed' }), b: p({ required: false }) }), today)).toBe('completed')
    expect(personStatus(person({ a: p({ status: 'in_progress', dueOn: '2026-12-21' }) }), today)).toBe('due_soon')
    expect(personStatus(person({ a: p({ status: 'completed' }), b: p({}) }), today)).toBe('in_progress')
    expect(personStatus(person({ a: p({ required: false }) }), today)).toBe('not_started')
    expect(nextDue(person({ a: p({ dueOn: '2027-01-30' }), b: p({ dueOn: '2027-01-02' }), c: p({ status: 'completed', dueOn: '2026-12-01' }) }))).toBe('2027-01-02')
    expect(nextDue(person({ a: p({}) }))).toBeNull()
  })

  it('shows trainings someone must take first, the most assigned first, at most 20', () => {
    const trainings = Array.from({ length: 24 }, (_, i) => ({ id: `t${i}`, title: `T ${String(i).padStart(2, '0')}` }))
    const cells = Object.fromEntries(trainings.map((t, i) => [t.id, p({ required: i !== 0 })]))
    const people = [person(cells), person({ t5: p({}) }, { userId: 'v' })]
    const shown = matrixColumns({ trainings, people })
    expect(shown).toHaveLength(20)
    expect(shown[0]).toBe('t5')
    expect(shown).not.toContain('t0')
  })
})

describe('attempts at a quiz', () => {
  it('has no limit unless one is set, and counts those given since', () => {
    expect(attemptsLeft({ maxAttempts: null, extra: 0 }, 7)).toBeNull()
    expect(attemptsLeft({ maxAttempts: 3, extra: 0 }, 1)).toBe(2)
    expect(attemptsLeft({ maxAttempts: 3, extra: 0 }, 3)).toBe(0)
    expect(attemptsLeft({ maxAttempts: 3, extra: 2 }, 3)).toBe(2)
    expect(attemptsLeft({ maxAttempts: 1, extra: 0 }, 4)).toBe(0)
  })
})

describe('Reports', () => {
  const single = (id: string, prompt: string): AttemptQuestion => ({ question: { id, kind: 'single', prompt, explanation: '', sectionId: null, drafted: false, options: [{ id: 'a', text: 'A', correct: true }, { id: 'b', text: 'B', correct: false }] }, shown: ['a', 'b'] })
  it('lists the questions answered wrong, the largest share first, then the most answered; never one nobody got wrong', () => {
    const sheet = (answers: Record<string, string>) => ({ trainingId: 't', documentId: 'd', questions: [single('q1', 'Who approves?'), single('q2', 'When?'), single('q3', 'Where?')], answers })
    const missed = missedQuestions([sheet({ q1: 'b', q2: 'b', q3: 'a' }), sheet({ q1: 'b', q2: 'a', q3: 'a' }), sheet({ q1: 'a', q3: 'a' }), sheet({ q1: 'a', q2: 'b', q3: 'a' })])
    expect(missed.map((m) => [m.questionId, m.wrong, m.answered])).toEqual([['q2', 3, 4], ['q1', 2, 4]])
    expect(missed[0]).toMatchObject({ prompt: 'When?', trainingId: 't', documentId: 'd' })
  })

  it('takes the middle value, or the mean of the two middle ones', () => {
    expect(median([])).toBeNull()
    expect(median([9, 1, 4])).toBe(4)
    expect(median([1, 2, 3, 10])).toBe(2.5)
  })

  it('counts days from joining to finishing every required training, for people who joined in the range and have finished', () => {
    const since = '2026-11-01T00:00:00Z'
    const done = (at: string) => p({ status: 'completed', completedAt: at })
    expect(daysToFinish([
      person({ a: done('2026-12-04T09:00:00Z'), b: done('2026-12-11T09:00:00Z'), c: p({ required: false }) }),
      person({ a: done('2026-12-02T09:00:00Z'), b: p({ status: 'in_progress' }) }),
      person({ a: done('2026-12-05T09:00:00Z') }, { joinedAt: '2026-10-01T09:00:00Z' }),
      person({ c: p({ required: false, status: 'completed', completedAt: '2026-12-02T09:00:00Z' }) }),
    ], since)).toEqual([10])
  })
})
