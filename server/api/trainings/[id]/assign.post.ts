import { z } from 'zod'
import { audienceLabel } from '#shared/training'

const Line = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('role'), role: z.enum(['owner', 'admin', 'approver', 'viewer']) }),
  z.object({ kind: z.literal('team'), departmentId: z.string().uuid() }),
  z.object({ kind: z.literal('person'), userId: z.string().min(1) }),
])
const Body = z.object({
  orgId: z.string().uuid(),
  lines: z.array(Line).min(1, 'Choose who to assign it to').max(200),
  required: z.boolean().default(true),
})

/** To groups that keep themselves up to date: whoever joins a team or role later is assigned it too */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const { lines, required } = parsed.data
  const { who, training, orgId } = await trainingFor(event, 'manage')
  if (training.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'Restore the training before assigning it' })
  const db = admin()

  const departmentIds = lines.flatMap((l) => (l.kind === 'team' ? [l.departmentId] : []))
  const userIds = lines.flatMap((l) => (l.kind === 'person' ? [l.userId] : []))
  const [{ data: deps }, { data: people }] = await Promise.all([
    departmentIds.length ? db.from('department').select('id, name').eq('org_id', orgId).in('id', departmentIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    userIds.length ? db.from('org_member').select('user_id, display_name, email').eq('org_id', orgId).in('user_id', userIds) : Promise.resolve({ data: [] as { user_id: string; display_name: string; email: string }[] }),
  ])
  const depName = new Map((deps ?? []).map((d) => [d.id, d.name]))
  const personName = new Map((people ?? []).map((p) => [p.user_id, p.display_name || p.email]))
  if (departmentIds.some((id) => !depName.has(id))) throw createError({ statusCode: 409, statusMessage: 'That team no longer exists' })
  if (userIds.some((id) => !personName.has(id))) throw createError({ statusCode: 409, statusMessage: 'Someone you chose is no longer in the workspace' })

  const rows = lines.map((l) => ({
    org_id: orgId, training_id: training.id, kind: l.kind, required, created_by: who.userId,
    role: l.kind === 'role' ? l.role : null,
    department_id: l.kind === 'team' ? l.departmentId : null,
    user_id: l.kind === 'person' ? l.userId : null,
  }))
  const { data: existing } = await db.from('training_audience').select('id, kind, role, department_id, user_id').eq('training_id', training.id)
  const same = (a: { kind: string; role: string | null; department_id: string | null; user_id: string | null }, r: typeof rows[number]) =>
    a.kind === r.kind && a.role === r.role && a.department_id === r.department_id && a.user_id === r.user_id
  const fresh = rows.filter((r) => !(existing ?? []).some((a) => same(a, r)))
  const again = (existing ?? []).filter((a) => rows.some((r) => same(a, r))).map((a) => a.id)

  const { error } = fresh.length ? await db.from('training_audience').insert(fresh) : { error: null }
  const { error: updated } = again.length ? await db.from('training_audience').update({ required }).in('id', again) : { error: null }
  if (error || updated) {
    console.warn('[training] assign failed', (error ?? updated)!.code, (error ?? updated)!.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not assign the training' })
  }
  const labels = lines.map((l) => audienceLabel({
    kind: l.kind, role: l.kind === 'role' ? l.role : null,
    department: l.kind === 'team' ? depName.get(l.departmentId)! : null,
    name: l.kind === 'person' ? personName.get(l.userId)! : null,
  }))
  await auditAs(who, orgId, 'training.assigned', trainingTarget(training), { to: labels, required })
  return { ok: true }
})
