import { readAll } from '#shared/utils/read-all'
import { PROGRESS_LABEL, cellStatus, progressText, type TrainingMatrix } from '#shared/training'
import { ACCESS_LABEL } from '#shared/utils/roles'

/** One row per person and training they were given, with their progress and best quiz scores */
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const who = await member(event, q.orgId, 'editor')
  const orgId = String(q.orgId)
  const [{ data: org }, { data: matrix, error }] = await Promise.all([
    who.db.from('organization').select('time_zone').eq('id', orgId).single(),
    who.db.rpc('training_matrix', { p_org: orgId }),
  ])
  if (error || !matrix) throw createError({ statusCode: 403, statusMessage: 'Only those who see everyone’s training can export it' })
  const m = matrix as unknown as TrainingMatrix
  const zone = org?.time_zone ?? 'UTC'
  const today = new Date().toLocaleDateString('en-CA', { timeZone: zone })

  const { data: attempts } = await readAll<{ training_id: string; user_id: string; score: number; document: { number: string } | null }>((from, to) =>
    who.db.from('training_quiz_attempt').select('training_id, user_id, score, document(number)').eq('org_id', orgId).not('submitted_at', 'is', null).order('id').range(from, to) as any)
  const best = new Map<string, Map<string, number>>()
  for (const a of attempts ?? []) {
    const key = `${a.user_id}:${a.training_id}`
    const byDoc = best.get(key) ?? new Map<string, number>()
    const number = a.document?.number ?? ''
    byDoc.set(number, Math.max(byDoc.get(number) ?? 0, a.score))
    best.set(key, byDoc)
  }

  const header = ['Person', 'Team', 'Access', 'Training', 'Required', 'Status', 'Documents done', 'Assigned', 'Due', 'Completed', 'Best quiz scores']
  const rows = m.people.flatMap((p) => m.trainings.flatMap((t) => {
    const c = p.cells[t.id]
    if (!c) return []
    const scores = [...(best.get(`${p.userId}:${t.id}`) ?? new Map<string, number>())].sort((a, b) => a[0].localeCompare(b[0])).map(([n, s]) => `${n} ${s}%`).join('; ')
    const status = cellStatus(c, today)
    return [[
      p.name, p.team ?? '', ACCESS_LABEL[p.role], t.title, c.required ? 'Yes' : 'No', status === 'due_soon' ? 'Due soon' : PROGRESS_LABEL[c.status], progressText(c),
      timeInZone(c.assignedAt, zone), c.dueOn ?? '', c.completedAt ? timeInZone(c.completedAt, zone) : '', scores,
    ]]
  }))
  await auditAs(who, orgId, 'training.report_exported', { type: 'training', id: orgId, label: 'training report' }, { rows: rows.length })
  const csv = '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="Training report ${today}.csv"`,
    'cache-control': 'private, no-store',
  })
  return csv
})
