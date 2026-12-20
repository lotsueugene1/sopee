import { createTransport } from 'nodemailer'
import { NOTIFICATION_KINDS, type NotificationKind } from '#shared/notifications'

/*
 * Sopee's own email, over SMTP: Amazon SES's SMTP endpoint when deployed (SMTP_HOST, SMTP_PORT,
 * SMTP_USER, SMTP_PASSWORD and EMAIL_FROM, with links to PUBLIC_APP_URL), the local stack's
 * Mailpit in development. Deployed with nothing set, nothing is sent. SMTP needs no AWS
 * permissions on the app's role, only SES SMTP credentials kept as secrets. The backend sends its
 * own sign-in emails.
 */

export interface Email {
  to: string; subject: string; html: string; text: string
  /** One-click unsubscribe (RFC 8058): the mail app's own button POSTs here */
  unsubscribe?: string
}
/** `off`: email isn't set up, as against a server refusing it */
export type SendResult = { sent: true } | { sent: false; off: boolean; reason: string }

export interface EmailSettings { host: string; port: number; from: string; user: string; pass: string; origin: string }

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|::1)$/

/** Where Sopee sends email from and links to, or null when it isn't set up */
export function emailSettings(env: Record<string, string | undefined> = process.env, dev = !!import.meta.dev): EmailSettings | null {
  const host = env.SMTP_HOST?.trim() || (dev ? '127.0.0.1' : '')
  const from = env.EMAIL_FROM?.trim() || (dev ? 'Sopee <noreply@sopee.local>' : '')
  // Links in an email must reach the deployed app, never localhost
  const origin = (env.PUBLIC_APP_URL?.trim() || (dev ? `http://localhost:${env.PORT ?? 3000}` : '')).replace(/\/$/, '')
  if (!host || !from || !origin) return null
  const port = Number(env.SMTP_PORT) || (env.SMTP_HOST?.trim() ? 587 : 1025)
  return { host, port, from, user: env.SMTP_USER?.trim() ?? '', pass: env.SMTP_PASSWORD ?? '', origin }
}

// Names kept for examples and tests (RFC 2606, RFC 6761): mail to them can only bounce
const RESERVED = /@(?:[^@\s]+\.)?(?:example\.(?:com|net|org)|example|test|invalid|localhost)$/i

/**
 * Mail a real server would only bounce: made-up addresses, like the demo workspace's people, sent
 * anywhere but a local catch-all such as Mailpit. Bounces count against the sender with SES.
 */
export const wouldBounce = (address: string, s: EmailSettings) => !LOOPBACK.test(s.host) && RESERVED.test(address.trim())

/** STARTTLS required except on 465 and on loopback (Mailpit). 20 s timeouts, not two minutes. */
export function transportOptions(s: EmailSettings) {
  const secure = s.port === 465
  return {
    host: s.host,
    port: s.port,
    secure,
    requireTLS: !secure && !LOOPBACK.test(s.host),
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 20_000,
  }
}

let transport: { key: string; send: ReturnType<typeof createTransport> } | null = null

/** Never throws: says whether it was sent and, if not, why. */
export async function sendEmail(email: Email): Promise<SendResult> {
  const s = emailSettings()
  if (!s) return { sent: false, off: true, reason: 'Sopee isn’t set up to send email' }
  const key = JSON.stringify(s)
  if (transport?.key !== key) transport = { key, send: createTransport(transportOptions(s)) }
  try {
    // An object, not a string: "a b@x.com" would be read as the name "a" and the address b@x.com
    await transport.send.sendMail({
      from: s.from, to: { name: '', address: email.to }, subject: email.subject, html: email.html, text: email.text,
      ...(email.unsubscribe ? { list: { unsubscribe: email.unsubscribe }, headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
    })
    return { sent: true }
  } catch (e) {
    const err = e as { code?: string; responseCode?: number; command?: string }
    console.warn('[email] send failed', err.code ?? '', err.responseCode ?? '', err.command ?? '')
    return { sent: false, off: false, reason: 'The email server didn’t accept it' }
  }
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Plain text: the layout escapes it */
export interface EmailContent {
  subject: string
  heading: string
  paragraphs: string[]
  action?: { label: string; url: string }
  footer: string
  footerLinks?: { label: string; url: string }[]
}

// Sopee's colors (app/assets/css/main.css). Nothing pure white or black, which some mail apps invert themselves
const LIGHT = { canvas: '#fafafa', card: '#fffffe', cardLine: '#e3e3e3', ink: '#151515', ink2: '#3d3d3d', faint: '#5e5e5e', accent: '#3361ff' }
const DARK = { canvas: '#181818', card: '#1a1a1a', cardLine: '#282828', ink: '#ededed', ink2: '#b4b4b4', faint: '#9a9a9a', accent: '#5b7fff' }
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif`

/**
 * One email in Sopee's look, as HTML and plain text: tables and inline styles, as mail apps need,
 * light and dark.
 */
export function emailLayout(c: EmailContent): { html: string; text: string } {
  const e = escapeHtml
  const pad = 'padding-left:32px;padding-right:32px'
  const paragraphs = c.paragraphs.map((s, i) => `<p class="sp-ink2" style="margin:${i ? 12 : 8}px 0 0;font-size:14px;line-height:21px;color:${LIGHT.ink2}">${e(s)}</p>`).join('')
  const button = c.action
    ? `<a href="${e(c.action.url)}" style="display:inline-block;background-color:${LIGHT.accent};color:#ffffff;font-family:${FONT};font-size:14px;line-height:20px;font-weight:500;text-decoration:none;border-radius:8px;padding:12px 18px">${e(c.action.label)}</a>`
    : ''
  const links = c.footerLinks?.length
    ? `<p class="sp-faint" style="margin:8px 0 0;font-size:12px;line-height:18px;color:${LIGHT.faint}">${c.footerLinks.map((l) => `<a class="sp-faint" href="${e(l.url)}" style="color:${LIGHT.faint};text-decoration:underline">${e(l.label)}</a>`).join(' · ')}</p>`
    : ''
  const html = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${e(c.subject)}</title>
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark;}
@media (prefers-color-scheme:dark){
  .sp-canvas{background-color:${DARK.canvas} !important;}
  .sp-card{background-color:${DARK.card} !important;border-color:${DARK.cardLine} !important;}
  .sp-ink{color:${DARK.ink} !important;}
  .sp-ink2{color:${DARK.ink2} !important;}
  .sp-faint{color:${DARK.faint} !important;}
  .sp-accent{color:${DARK.accent} !important;}
}
</style>
</head>
<body class="sp-canvas" style="margin:0;padding:0;background-color:${LIGHT.canvas};-webkit-text-size-adjust:100%">
<div style="display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0">${e(c.paragraphs[0] ?? c.heading)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sp-canvas" style="background-color:${LIGHT.canvas};font-family:${FONT}">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td style="padding-bottom:16px;${pad}"><span class="sp-ink" style="font-size:20px;line-height:25px;font-weight:700;letter-spacing:-1px;color:${LIGHT.ink}">sop<span class="sp-accent" style="color:${LIGHT.accent}">ee</span></span></td></tr>
<tr><td class="sp-card" style="background-color:${LIGHT.card};border:1px solid ${LIGHT.cardLine};border-radius:10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="padding-top:28px;${pad}"><h1 class="sp-ink" style="margin:0;font-size:20px;line-height:28px;font-weight:500;letter-spacing:-0.3px;color:${LIGHT.ink}">${e(c.heading)}</h1>${paragraphs}</td></tr>
<tr><td style="padding-top:24px;padding-bottom:28px;${pad}">${button}</td></tr>
</table>
</td></tr>
<tr><td style="padding-top:16px;${pad}"><p class="sp-faint" style="margin:0;font-size:12px;line-height:18px;color:${LIGHT.faint}">${e(c.footer)}</p>${links}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`
  const text = [
    c.heading,
    ...c.paragraphs,
    ...(c.action ? [`${c.action.label}: ${c.action.url}`] : []),
    c.footer,
    ...(c.footerLinks ?? []).map((l) => `${l.label}: ${l.url}`),
  ].join('\n\n') + '\n'
  return { html, text }
}

/** One notification as an email: what happened, a button to it, and how to stop this kind */
export function notificationEmail(n: {
  to: string; workspace: string; kind: NotificationKind; line: string; more: string
  url: string; settingsUrl: string; unsubscribeUrl: string
}): Email {
  const subject = `[${n.workspace}] ${n.line}`
  const reason = NOTIFICATION_KINDS.find((k) => k.kind === n.kind)!.reason
  return {
    to: n.to,
    subject,
    unsubscribe: n.unsubscribeUrl,
    ...emailLayout({
      subject,
      heading: n.line,
      paragraphs: n.more ? [n.more] : [],
      action: { label: 'View it in Sopee', url: n.url },
      footer: `Sent by Sopee for ${n.workspace}. You’re receiving this because ${reason}.`,
      footerLinks: [{ label: 'Manage notifications', url: n.settingsUrl }, { label: 'Unsubscribe', url: n.unsubscribeUrl }],
    }),
  }
}
