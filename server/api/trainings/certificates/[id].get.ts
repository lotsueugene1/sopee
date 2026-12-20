import { certificatePdf } from '../../../services/training/certificate'
import { isUuid } from '#shared/utils/ids'

/** The person downloads their own; the workspace's owners, admins and approvers anyone's, as they read the record */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!isUuid(id)) throw createError({ statusCode: 404, statusMessage: 'That certificate doesn’t exist' })
  const orgId = getQuery(event).orgId
  const who = await member(event, orgId)
  const { data: c } = await who.db.from('training_certificate')
    .select('number, person_name, training_title, org_name, completed_at, training_id')
    .eq('id', id).eq('org_id', String(orgId)).maybeSingle()
  if (!c) throw createError({ statusCode: 404, statusMessage: 'That certificate doesn’t exist' })
  const db = admin()
  const [{ data: org }, { data: training }] = await Promise.all([
    db.from('organization').select('time_zone').eq('id', String(orgId)).single(),
    db.from('training').select('certificate_checkable').eq('id', c.training_id).maybeSingle(),
  ])
  const timeZone = org?.time_zone ?? 'UTC'
  const day = (d: Date, zone: string) => d.toLocaleDateString('en-US', { timeZone: zone, dateStyle: 'medium' })
  const body = Buffer.from(await certificatePdf({
    number: c.number,
    person: c.person_name,
    training: c.training_title,
    workspace: c.org_name,
    completedOn: day(new Date(c.completed_at), timeZone),
    checkUrl: training?.certificate_checkable ? `${appOrigin(event)}/verify/${c.number}` : null,
  }))
  const name = fileName(`Certificate ${c.training_title} ${c.person_name}`)
  setResponseHeaders(event, {
    'content-type': 'application/pdf',
    'content-disposition': `attachment; filename="${name}.pdf"; filename*=UTF-8''${encodeURIComponent(`${name}.pdf`)}`,
    'cache-control': 'private, no-store',
  })
  return body
})
