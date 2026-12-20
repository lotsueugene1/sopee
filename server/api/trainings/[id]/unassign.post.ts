import { z } from 'zod'
import { audienceLabel } from '#shared/training'

const Body = z.object({ orgId: z.string().uuid(), audienceId: z.string().uuid() })

/** Unfinished assignments that came only from this line go; finished ones stay on record */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const { who, training, orgId } = await trainingFor(event, 'manage')
  const db = admin()
  const { data: line } = await db.from('training_audience').select('id, kind, role, user_id, department(name)').eq('id', parsed.data.audienceId).eq('training_id', training.id).maybeSingle()
  if (!line) throw createError({ statusCode: 404, statusMessage: 'It’s no longer assigned to them' })
  const { data: person } = line.user_id ? await db.from('org_member').select('display_name, email').eq('org_id', orgId).eq('user_id', line.user_id).maybeSingle() : { data: null }
  const { error } = await db.from('training_audience').delete().eq('id', line.id)
  if (error) {
    console.warn('[training] unassign failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not remove the assignment' })
  }
  const label = audienceLabel({
    kind: line.kind as 'everyone', role: line.role as 'viewer' | null,
    department: (line.department as unknown as { name: string } | null)?.name ?? null,
    name: person ? person.display_name || person.email : null,
  })
  await auditAs(who, orgId, 'training.unassigned', trainingTarget(training), { from: label })
  return { ok: true }
})
