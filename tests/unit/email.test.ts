import { describe, expect, it } from 'vitest'
import { emailLayout, emailSettings, notificationEmail, transportOptions, wouldBounce } from '../../server/utils/email'
import { inWorkspace, unsubscribeUrl } from '../../server/services/notifications/email'
import { NOTIFICATION_KINDS } from '#shared/notifications'

describe('email settings', () => {
  it('sends nothing when deployed without a mail server, an address to send from and the app’s address', () => {
    expect(emailSettings({}, false)).toBeNull()
    expect(emailSettings({ SMTP_HOST: 'email-smtp.us-east-2.amazonaws.com', EMAIL_FROM: 'Sopee <n@x.co>' }, false)).toBeNull()
    expect(emailSettings({ SMTP_HOST: 'email-smtp.us-east-2.amazonaws.com', EMAIL_FROM: 'Sopee <n@x.co>', PUBLIC_APP_URL: 'https://sopee.example/' }, false))
      .toEqual({ host: 'email-smtp.us-east-2.amazonaws.com', port: 587, from: 'Sopee <n@x.co>', user: '', pass: '', origin: 'https://sopee.example' })
  })

  it('uses the local Mailpit in development', () => {
    expect(emailSettings({}, true)).toMatchObject({ host: '127.0.0.1', port: 1025, origin: 'http://localhost:3000' })
    expect(emailSettings({ SMTP_PORT: '1026', PORT: '3005' }, true)).toMatchObject({ port: 1026, origin: 'http://localhost:3005' })
  })

  it('requires TLS except on 465 and on this machine', () => {
    const ses = emailSettings({ SMTP_HOST: 'email-smtp.us-east-2.amazonaws.com', SMTP_USER: 'u', SMTP_PASSWORD: 'p', EMAIL_FROM: 'a@b.co', PUBLIC_APP_URL: 'https://s.co' }, false)!
    expect(transportOptions(ses)).toMatchObject({ secure: false, requireTLS: true, auth: { user: 'u', pass: 'p' } })
    expect(transportOptions({ ...ses, port: 465 })).toMatchObject({ secure: true, requireTLS: false })
    expect(transportOptions(emailSettings({}, true)!)).toMatchObject({ requireTLS: false, auth: undefined })
  })

  it('doesn’t send made-up addresses to a real mail server, where they would bounce', () => {
    const ses = emailSettings({ SMTP_HOST: 'email-smtp.us-east-2.amazonaws.com', EMAIL_FROM: 'a@b.co', PUBLIC_APP_URL: 'https://s.co' }, false)!
    const mailpit = emailSettings({}, true)!
    for (const a of ['linda.park@example.com', 'x@mail.example.org', 'y@acme.test', 'z@host.invalid', 'q@localhost']) {
      expect(wouldBounce(a, ses), a).toBe(true)
      expect(wouldBounce(a, mailpit), a).toBe(false)
    }
    for (const a of ['someone@gmail.com', 'ops@examples.com', 'me@test.io']) expect(wouldBounce(a, ses), a).toBe(false)
  })
})

describe('notification emails', () => {
  const email = notificationEmail({
    to: 'linda@acme.co', workspace: 'Acme <Ops>', kind: 'approval', line: '“Refunds” is waiting for your approval', more: 'CR-12 · from Sam',
    url: 'https://s.co/review/1?workspace=o1', settingsUrl: 'https://s.co/account?workspace=o1#notifications', unsubscribeUrl: 'https://s.co/unsubscribe?t=abc&kind=approval',
  })

  it('says what happened, links to it, and says why it came', () => {
    expect(email.subject).toBe('[Acme <Ops>] “Refunds” is waiting for your approval')
    expect(email.text).toContain('View it in Sopee: https://s.co/review/1?workspace=o1')
    expect(email.text).toContain(`You’re receiving this because ${NOTIFICATION_KINDS[0]!.reason}`)
    expect(email.text).toContain('Unsubscribe: https://s.co/unsubscribe?t=abc&kind=approval')
  })

  it('escapes what people wrote and offers one-click unsubscribe', () => {
    expect(email.html).toContain('Acme &lt;Ops&gt;')
    expect(email.html).not.toContain('Acme <Ops>')
    expect(email.html).toContain('href="https://s.co/unsubscribe?t=abc&amp;kind=approval"')
    expect(email.unsubscribe).toBe('https://s.co/unsubscribe?t=abc&kind=approval')
  })

  it('has a reason for every kind', () => {
    for (const k of NOTIFICATION_KINDS) expect(k.reason.length, k.kind).toBeGreaterThan(10)
  })

  it('lays out a heading, paragraphs and a button in light and dark', () => {
    const { html, text } = emailLayout({ subject: 's', heading: 'H', paragraphs: ['one', 'two'], action: { label: 'Go', url: 'https://s.co' }, footer: 'f' })
    expect(html).toContain('prefers-color-scheme:dark')
    expect(html).toMatch(/<h1[^>]*>H<\/h1>/)
    expect(text).toBe('H\n\none\n\ntwo\n\nGo: https://s.co\n\nf\n')
  })
})

describe('links in emails', () => {
  it('open the workspace they are about', () => {
    expect(inWorkspace('https://s.co', '/review/abc', 'o1')).toBe('https://s.co/review/abc?workspace=o1')
    expect(inWorkspace('https://s.co', '/library/d1?tab=read', 'o1')).toBe('https://s.co/library/d1?tab=read&workspace=o1')
    expect(inWorkspace('https://s.co', '/account#notifications', 'o 1')).toBe('https://s.co/account?workspace=o%201#notifications')
  })

  it('unsubscribe one kind with the person’s token', () => {
    expect(unsubscribeUrl('https://s.co', 'a&b', 'review_due')).toBe('https://s.co/unsubscribe?t=a%26b&kind=review_due')
  })
})
