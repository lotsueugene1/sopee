import { isNotificationKind, notificationText, type NotificationKind } from '#shared/notifications'

/*
 * A notification's email, five minutes after it came (the job private.notify queues). Not sent once
 * it's been read in Sopee, email is off for its kind, the person has left, or it was told again
 * since (that one has its own email).
 */

export type EmailOutcome = 'sent' | 'gone' | 'read' | 'newer' | 'already' | 'off' | 'not_member' | 'no_email' | 'not_set_up'

/** Where the person reads it or settles their settings: links that open its workspace */
export const inWorkspace = (origin: string, path: string, orgId: string) => {
  const [p = '', hash] = path.split('#')
  return `${origin}${p}${p.includes('?') ? '&' : '?'}workspace=${encodeURIComponent(orgId)}${hash ? `#${hash}` : ''}`
}
export const unsubscribeUrl = (origin: string, token: string, kind: NotificationKind) =>
  `${origin}/unsubscribe?t=${encodeURIComponent(token)}&kind=${encodeURIComponent(kind)}`

/** "Jan 12", with the year when it isn't this year's */
const dayText = (day: string) => {
  const sameYear = day.slice(0, 4) === new Date().toISOString().slice(0, 4)
  return new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' })
}

export async function emailNotification(payload: { notification_id?: unknown; at?: unknown }): Promise<EmailOutcome> {
  const db = admin()
  const { data: n } = await db.from('notification')
    .select('id, org_id, user_id, kind, event, ref, title, actor_label, detail, link, created_at, read_at, emailed_at')
    .eq('id', String(payload.notification_id)).maybeSingle()
  if (!n) return 'gone'
  if (n.read_at) return 'read'
  if (Date.parse(n.created_at) !== Date.parse(String(payload.at))) return 'newer'
  if (n.emailed_at) return 'already'
  if (!isNotificationKind(n.kind)) return 'gone'
  const kind = n.kind

  const settings = emailSettings()
  if (!settings) return 'not_set_up'
  const { data: setting } = await db.from('notification_setting').select('email').eq('user_id', n.user_id).eq('org_id', n.org_id).eq('kind', kind).maybeSingle()
  if (setting && !setting.email) return 'off'
  const { data: m } = await db.from('org_member').select('email, organization(name)').eq('org_id', n.org_id).eq('user_id', n.user_id).maybeSingle()
  if (!m) return 'not_member'
  if (!m.email || wouldBounce(m.email, settings)) return 'no_email'
  const workspace = (m.organization as unknown as { name: string } | null)?.name ?? 'Sopee'

  const token = await emailKey(n.org_id, n.user_id)
  const text = notificationText({ kind, event: n.event, ref: n.ref, title: n.title, actorLabel: n.actor_label, detail: (n.detail ?? {}) as never }, dayText)
  const sent = await sendEmail(notificationEmail({
    to: m.email, workspace, kind, line: text.line, more: text.more,
    url: inWorkspace(settings.origin, n.link, n.org_id),
    settingsUrl: inWorkspace(settings.origin, '/account#notifications', n.org_id),
    unsubscribeUrl: unsubscribeUrl(settings.origin, token, kind),
  }))
  // A server that refused it is tried again; Sopee not set up to send email is not
  if (!sent.sent && !sent.off) throw Object.assign(new Error(sent.reason), { code: 'email_refused' })
  if (!sent.sent) return 'not_set_up'
  await db.from('notification').update({ emailed_at: new Date().toISOString() }).eq('id', n.id)
  return 'sent'
}

/** The person's unsubscribe token in the workspace, made the first time it's needed */
export async function emailKey(orgId: string, userId: string): Promise<string> {
  const db = admin()
  await db.from('notification_email_key').upsert({ org_id: orgId, user_id: userId }, { onConflict: 'org_id,user_id', ignoreDuplicates: true })
  const { data } = await db.from('notification_email_key').select('token').eq('org_id', orgId).eq('user_id', userId).single()
  return data!.token
}
