/*
 * One-click unsubscribe (RFC 8058): a mail app's own unsubscribe button POSTs here, without cookies
 * or a sign-in, and so does the unsubscribe page's button. Opening the link in a browser shows the
 * page instead, which changes nothing until the button is pressed, so a link checker can't
 * unsubscribe anyone.
 */
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const { data, error } = await admin().rpc('email_unsubscribe', { p_token: String(q.t ?? ''), p_kind: String(q.kind ?? '') })
  if (error) {
    console.warn('[notifications] unsubscribe failed', error.code, error.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not unsubscribe. Try again.' })
  }
  if (!data) throw createError({ statusCode: 404, statusMessage: 'This unsubscribe link isn’t valid' })
  return { ok: true }
})
