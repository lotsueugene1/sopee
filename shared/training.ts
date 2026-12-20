import type { DocType } from './library'
import { isRight, type AttemptQuestion, type QuizAnswer, type StepQuiz } from './quiz'
import type { MemberRole } from './types/sopee'

export type TrainingStatus = 'draft' | 'published' | 'archived'
/** One person's progress, as the database works it out */
export type ProgressStatus = 'not_started' | 'in_progress' | 'completed' | 'overdue'
export type AudienceKind = 'everyone' | 'role' | 'team' | 'person'

export const PROGRESS_LABEL: Record<ProgressStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
  overdue: 'Overdue',
}
export const TRAINING_STATUS_LABEL: Record<TrainingStatus, string> = { draft: 'Draft', published: 'Published', archived: 'Archived' }

/** Due within this many days, counting today */
export const DUE_SOON_DAYS = 7
export const MAX_STEPS = 40
export const MAX_DUE_DAYS = 365
export const TITLE_MAX = 200
export const DESCRIPTION_MAX = 2000

export interface TrainingOwner { id: string; name: string }

export interface Progress {
  required: boolean
  assignedAt: string
  dueOn: string | null
  status: ProgressStatus
  total: number
  done: number
  completedAt: string | null
}

export interface MyTraining extends Progress {
  id: string
  title: string
  description: string
  inOrder: boolean
  owner: TrainingOwner | null
  /** Their certificate, once they've finished a training that awards one */
  certificateId?: string | null
}

/** A certificate of completion, kept as it was when awarded */
export interface TrainingCertificate { id: string; number: string; completedAt: string }

export interface TrainingSummary {
  id: string
  title: string
  description: string
  status: TrainingStatus
  inOrder: boolean
  dueDays: number | null
  owner: TrainingOwner | null
  steps: number
  assigned: number
  completed: number
  overdue: number
  updatedAt: string
  publishedAt: string | null
}

export interface TrainingStep {
  id: string
  position: number
  document: { id: string; number: string; title: string; status: 'draft' | 'published' | 'archived'; version: number; docType: DocType; requiresAcknowledgment: boolean }
  /** When it counts as done for the reader: read, and its quiz passed when it has one */
  doneAt: string | null
  readAt: string | null
  quiz: (StepQuiz & { ready: number }) | null
  /** The reader's own submitted attempts */
  myQuiz: { attempts: number; best: number | null; passedAt: string | null } | null
}

export interface TrainingAudience {
  id: string
  kind: AudienceKind
  role: MemberRole | null
  departmentId: string | null
  department: string | null
  userId: string | null
  name: string | null
  required: boolean
}

export interface TrainingPerson extends Progress {
  userId: string
  name: string
  role: MemberRole | null
  team: string | null
  /** False once they've left the workspace: a finished assignment stays on record */
  member: boolean
}

export interface TrainingPage {
  id: string
  orgId: string
  title: string
  description: string
  status: TrainingStatus
  inOrder: boolean
  dueDays: number | null
  /** Everyone who finishes it from when this was turned on gets a certificate */
  certificate: boolean
  /** Anyone given a certificate's number can check it */
  certificateCheckable: boolean
  publishedAt: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  owner: TrainingOwner | null
  steps: TrainingStep[]
  mine: Progress | null
  /** The reader's own certificate for it */
  myCertificate: TrainingCertificate | null
  audiences: TrainingAudience[]
  people: TrainingPerson[]
}

const DAY = 86_400_000
const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY

/** Overdue, due soon or neither, for an unfinished assignment, on `today` (YYYY-MM-DD) */
export function dueState(p: Pick<Progress, 'dueOn' | 'status'>, today: string): 'overdue' | 'due_soon' | null {
  if (!p.dueOn || p.status === 'completed') return null
  const left = dayNumber(p.dueOn) - dayNumber(today)
  if (left < 0) return 'overdue'
  return left < DUE_SOON_DAYS ? 'due_soon' : null
}

/** Overdue first, then due soon, then by due date, then the newest assignment */
export function byUrgency(today: string) {
  const rank = (p: Progress) => (p.status === 'completed' ? 3 : dueState(p, today) === 'overdue' ? 0 : dueState(p, today) === 'due_soon' ? 1 : 2)
  return (a: Progress, b: Progress) =>
    rank(a) - rank(b)
    || (a.dueOn && b.dueOn ? a.dueOn.localeCompare(b.dueOn) : a.dueOn ? -1 : b.dueOn ? 1 : 0)
    || b.assignedAt.localeCompare(a.assignedAt)
}

/** "2 of 5" */
export const progressText = (p: Pick<Progress, 'done' | 'total'>) => `${p.done} of ${p.total}`

/** With "Complete in order", a document opens once every one before it is done */
export function stepOpen(steps: TrainingStep[], index: number, inOrder: boolean): boolean {
  if (!inOrder) return true
  return steps.slice(0, index).every((s) => s.document.status !== 'published' || s.doneAt)
}

export const ROLE_PLURAL: Record<MemberRole, string> = { owner: 'Owners', admin: 'Admins', approver: 'Approvers', viewer: 'Viewers' }

/** How an audience line reads: "Everyone", "Approvers", "Support team", a person's name */
export function audienceLabel(a: Pick<TrainingAudience, 'kind' | 'role' | 'department' | 'name'>): string {
  if (a.kind === 'everyone') return 'Everyone'
  if (a.kind === 'role') return ROLE_PLURAL[a.role!]
  if (a.kind === 'team') return `${a.department ?? 'A team'} team`
  return a.name || 'Someone who left'
}

/** "Due 14 days after it’s assigned" */
export const dueDaysText = (days: number | null) => (days ? `Due ${days} ${days === 1 ? 'day' : 'days'} after it’s assigned` : 'No due date')

/** A cell of the people-by-trainings grid */
export type CellStatus = ProgressStatus | 'due_soon' | 'not_assigned'
export const CELL_STATUSES: CellStatus[] = ['completed', 'in_progress', 'not_started', 'due_soon', 'overdue', 'not_assigned']

export interface MatrixPerson {
  userId: string
  name: string
  role: MemberRole
  team: string | null
  joinedAt: string
  /** When they last read a training document or took a quiz */
  lastActiveAt: string | null
  /** By training id; a training missing here isn't assigned to them */
  cells: Record<string, Progress>
}
export interface TrainingMatrix {
  trainings: { id: string; title: string }[]
  people: MatrixPerson[]
}

export function cellStatus(c: Progress | undefined, today: string): CellStatus {
  if (!c) return 'not_assigned'
  return c.status !== 'overdue' && dueState(c, today) === 'due_soon' ? 'due_soon' : c.status
}

/** Where someone stands across their training: the required ones if they have any, else all of them */
export function personStatus(p: MatrixPerson, today: string): CellStatus {
  const all = Object.values(p.cells)
  if (!all.length) return 'not_assigned'
  const cells = all.some((c) => c.required) ? all.filter((c) => c.required) : all
  if (all.some((c) => c.status === 'overdue')) return 'overdue'
  if (cells.every((c) => c.status === 'completed')) return 'completed'
  if (all.some((c) => cellStatus(c, today) === 'due_soon')) return 'due_soon'
  return cells.some((c) => c.status !== 'not_started') ? 'in_progress' : 'not_started'
}

/** The earliest day something they haven't finished is due */
export function nextDue(p: MatrixPerson): string | null {
  return Object.values(p.cells).filter((c) => c.status !== 'completed' && c.dueOn).map((c) => c.dueOn!).sort()[0] ?? null
}

export const MATRIX_COLUMNS = 20
/** The grid's first columns: trainings someone must take, the most assigned first */
export function matrixColumns(m: TrainingMatrix): string[] {
  const given = (id: string) => m.people.filter((p) => p.cells[id]).length
  const required = m.trainings.filter((t) => m.people.some((p) => p.cells[t.id]?.required))
  return [...required].sort((a, b) => given(b.id) - given(a.id) || a.title.localeCompare(b.title)).slice(0, MATRIX_COLUMNS).map((t) => t.id)
}

/** "3 of 4": required trainings finished, of those given */
export function requiredDone(p: MatrixPerson): { done: number; total: number } {
  const required = Object.values(p.cells).filter((c) => c.required)
  return { done: required.filter((c) => c.status === 'completed').length, total: required.length }
}

export interface PersonAttempt { id: string; score: number; passed: boolean; startedAt: string; submittedAt: string; version: number }
export interface PersonStep {
  documentId: string
  number: string
  title: string
  readAt: string | null
  doneAt: string | null
  quiz: { id: string; passMark: number; maxAttempts: number | null; extra: number; attempts: PersonAttempt[] } | null
}
export interface PersonTraining extends Progress {
  id: string
  title: string
  /** Whether the reader may give this person more attempts */
  manage: boolean
  certificate: TrainingCertificate | null
  steps: PersonStep[]
}
export interface TrainingPersonRecord {
  userId: string
  name: string
  role: MemberRole | null
  team: string | null
  joinedAt: string | null
  member: boolean
  trainings: PersonTraining[]
}

/** Attempts still to use; null when there's no limit */
export const attemptsLeft = (q: { maxAttempts: number | null; extra: number }, used: number): number | null =>
  q.maxAttempts == null ? null : Math.max(0, q.maxAttempts + q.extra - used)

export interface MissedQuestion { questionId: string; prompt: string; trainingId: string; documentId: string; wrong: number; answered: number }
export interface TrainingInsights {
  attempts: number
  averageScore: number | null
  missed: (MissedQuestion & { documentNumber: string; documentTitle: string; trainingTitle: string })[]
}

/** Each question's share of wrong answers across submitted attempts, most missed first */
export function missedQuestions(sheets: { trainingId: string; documentId: string; questions: AttemptQuestion[]; answers: Record<string, QuizAnswer> | null }[]): MissedQuestion[] {
  const by = new Map<string, MissedQuestion>()
  for (const s of sheets) {
    for (const { question: q } of s.questions) {
      const key = `${s.trainingId}:${q.id}`
      const m = by.get(key) ?? { questionId: q.id, prompt: q.prompt, trainingId: s.trainingId, documentId: s.documentId, wrong: 0, answered: 0 }
      m.answered++
      if (!isRight(q, s.answers?.[q.id])) m.wrong++
      by.set(key, m)
    }
  }
  return [...by.values()].filter((m) => m.wrong > 0).sort((a, b) => b.wrong / b.answered - a.wrong / a.answered || b.answered - a.answered)
}

/** The middle value, or the mean of the two middle ones */
export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** Days from joining to finishing every required training given, for people who joined since `since` and have finished */
export function daysToFinish(people: MatrixPerson[], since: string): number[] {
  return people.flatMap((p) => {
    if (!p.joinedAt || p.joinedAt < since) return []
    const required = Object.values(p.cells).filter((c) => c.required)
    if (!required.length || required.some((c) => c.status !== 'completed' || !c.completedAt)) return []
    const last = Math.max(...required.map((c) => Date.parse(c.completedAt!)))
    return [Math.max(0, Math.round((last - Date.parse(p.joinedAt)) / 86_400_000))]
  })
}
