/*
 * The library's document-control vocabulary, shared by the server and the pages: document types,
 * templates, review dates and retention. Pure functions, no I/O.
 */

export type DocType = 'sop' | 'policy' | 'work_instruction' | 'checklist'
export type DocStatus = 'draft' | 'published' | 'archived'
export type ReviewState = 'ok' | 'due_soon' | 'overdue' | 'none'

export const DOC_TYPES: Record<DocType, { label: string; plural: string; hint: string }> = {
  sop: { label: 'SOP', plural: 'SOPs', hint: 'Step-by-step instructions for a procedure' },
  policy: { label: 'Policy', plural: 'Policies', hint: 'Rules and who is responsible for them' },
  work_instruction: { label: 'Work instruction', plural: 'Work instructions', hint: 'Detailed steps for one task' },
  checklist: { label: 'Checklist', plural: 'Checklists', hint: 'Tasks to tick off every time' },
}
export const isDocType = (v: unknown): v is DocType => typeof v === 'string' && v in DOC_TYPES

/** Guidance text in a template. A draft that still contains it can't be sent for approval. */
export const TEMPLATE_HINT = 'Replace this:'
const hint = (text: string) => `_${TEMPLATE_HINT} ${text}_`

export interface Template { id: DocType | 'blank'; label: string; description: string; markdown: string }

/**
 * Starting structures, following ISO 10013 and EPA QA/G-6: say what the document is for and who
 * it applies to before the steps, and keep exceptions, controls and references in their own
 * sections. Revision history isn't a section: Sopee keeps it and prints it on every export.
 */
export const TEMPLATES: Template[] = [
  {
    id: 'sop', label: 'Standard operating procedure', description: 'Purpose, scope, responsibilities, the steps, exceptions and controls',
    markdown: [
      '## 1. Purpose', hint('why this procedure exists and what it achieves.'),
      '## 2. Scope', hint('who and what it applies to, and what it doesn’t cover.'),
      '## 3. Responsibilities', hint('each role involved and what they’re responsible for.'),
      '## 4. Definitions', hint('terms and abbreviations a new employee might not know.'),
      '## 5. Prerequisites', hint('training, access, tools, materials or safety equipment needed before starting.'),
      '## 6. Procedure', '1. ' + hint('the first step, starting with a verb.'), '2. ' + hint('the next step.'),
      '## 7. Exceptions and escalation', hint('what to do when the normal steps don’t apply, and who to escalate to.'),
      '## 8. Quality and safety controls', hint('the checks that confirm it was done right, and the records to keep.'),
      '## 9. References', hint('related policies, forms, systems and regulations.'),
    ].join('\n\n'),
  },
  {
    id: 'policy', label: 'Policy', description: 'The rule, who it applies to, who owns it and what happens when it isn’t followed',
    markdown: [
      '## 1. Purpose', hint('the risk or goal this policy addresses.'),
      '## 2. Scope', hint('the people, locations and activities it applies to.'),
      '## 3. Policy', hint('the rules, stated plainly. Use “must” for requirements and “should” for recommendations.'),
      '## 4. Roles and responsibilities', hint('who owns the policy, who follows it and who checks it.'),
      '## 5. Exceptions', hint('how to ask for an exception and who can grant one.'),
      '## 6. Compliance', hint('how compliance is checked and what happens if the policy isn’t followed.'),
      '## 7. Related documents', hint('procedures that carry out this policy, and the regulations behind it.'),
    ].join('\n\n'),
  },
  {
    id: 'work_instruction', label: 'Work instruction', description: 'Exact steps for one task, with what to check and what to do if it goes wrong',
    markdown: [
      '## 1. Task', hint('the single task these instructions cover, and when to do it.'),
      '## 2. Before you start', '- ' + hint('tools, access, materials or protective equipment.'),
      '## 3. Steps', '1. ' + hint('the first step, starting with a verb.'), '2. ' + hint('the next step.'),
      '## 4. Check your work', hint('how to tell the task was done correctly.'),
      '## 5. If something goes wrong', hint('common problems, how to fix them and who to call.'),
    ].join('\n\n'),
  },
  {
    id: 'checklist', label: 'Checklist', description: 'Repeatable tasks to tick off, with who signs off',
    markdown: [
      '## 1. When to use this checklist', hint('the situation or schedule that calls for it.'),
      '## 2. Checklist', '- [ ] ' + hint('the first task.'), '- [ ] ' + hint('the next task.'),
      '## 3. Sign-off', hint('who confirms the checklist is complete, and where the record is kept.'),
    ].join('\n\n'),
  },
  { id: 'blank', label: 'Blank document', description: 'Start from an empty page', markdown: '## 1. Purpose\n\n' },
]
export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id)

/** Headings of sections that still contain template guidance. */
export function unfilledSections(sections: { number: string; heading: string; body: string }[]): string[] {
  return sections.filter((s) => s.body.includes(TEMPLATE_HINT)).map((s) => `${s.number} ${s.heading}`.trim())
}

/** `day` (YYYY-MM-DD) plus whole months, clamped to the end of shorter months (Jan 31 + 1 month = Feb 28). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = total % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/**
 * A change that isn't in the document yet: waiting on its approvers, or approved and waiting for
 * the rest of its change request (a change to several documents publishes them all together).
 */
export const isUnpublishedChange = (status: string) => status === 'pending' || status === 'changes_requested' || status === 'approved'

export const REVIEW_SOON_DAYS = 30

/** Whether a document's periodic review is overdue, due within 30 days, or fine. */
export function reviewState(nextReviewOn: string | null | undefined, today: string): ReviewState {
  if (!nextReviewOn) return 'none'
  const left = daysBetween(today, nextReviewOn)
  return left < 0 ? 'overdue' : left <= REVIEW_SOON_DAYS ? 'due_soon' : 'ok'
}

export const REVIEW_INTERVALS = [3, 6, 12, 24, 36] as const
export const intervalLabel = (months: number) => (months % 12 === 0 ? `${months / 12} ${months === 12 ? 'year' : 'years'}` : `${months} months`)

/** HIPAA 164.316(b)(2): policies and procedures are kept six years from when they were last in effect. */
export const PHI_MIN_RETENTION_YEARS = 6
export const retentionYears = (orgYears: number, handlesPhi: boolean) => (handlesPhi ? Math.max(orgYears, PHI_MIN_RETENTION_YEARS) : orgYears)

/** A department code from its name: Operations → OPS, Human Resources → HR. */
export function suggestCode(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  const code = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 4) : words[0]!.slice(0, 3)
  return /^[A-Z]/.test(code) ? code : `D${code}`.slice(0, 6)
}
export const isDepartmentCode = (code: string) => /^[A-Z][A-Z0-9]{1,5}$/.test(code)
/** suggestCode, made valid and unused: OPS, else OPS2, OPS3… (a one-letter suggestion becomes A2) */
export function uniqueCode(name: string, taken: Iterable<string>): string {
  const base = suggestCode(name)
  if (!base) return ''
  const used = new Set([...taken].map((c) => c.toUpperCase()))
  if (isDepartmentCode(base) && !used.has(base)) return base
  for (let n = 2; n < 1000; n++) {
    const code = `${base.slice(0, 6 - String(n).length)}${n}`
    if (isDepartmentCode(code) && !used.has(code)) return code
  }
  return base
}

export const SIGNATURE_MEANING: Record<'review' | 'approval', string> = { review: 'Reviewed', approval: 'Approved' }

/** The number a new document in a department gets: its code and next number (OPS-014). */
export const nextDocumentNumber = (d: { code: string; nextNumber: number } | undefined) => (d ? `${d.code}-${String(d.nextNumber).padStart(3, '0')}` : 'GEN-…')
