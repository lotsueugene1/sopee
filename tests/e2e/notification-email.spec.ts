import { expect, test, type Browser, type Page } from '@playwright/test'
import { LOCAL, MAIL_URL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn, type Account } from './accounts.ts'
import { ask, tokenOf } from './requests.ts'

/*
 * Notifications by email, in a workspace of the test's own, caught by the local stack's Mailpit. A
 * notice nobody has read five minutes on is emailed with a link to it; one read in Sopee by then
 * isn't. Each email's Unsubscribe link turns its kind off without a sign-in, and the account page
 * turns kinds on and off. The five minutes are skipped by moving the queued email's time forward,
 * then the background work runs as the open app runs it.
 */

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

type Person = Account & { id: string; name: string }
type Mail = { ID: string; Subject: string }

/** The emails Mailpit caught for an address, newest first */
async function mailTo(address: string): Promise<Mail[]> {
  const res = await fetch(`${MAIL_URL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)
  return ((await res.json()) as { messages?: Mail[] }).messages ?? []
}
async function mailpitUp(): Promise<boolean> {
  return fetch(`${MAIL_URL}/api/v1/info`).then((r) => r.ok, () => false)
}

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database and reads the local Mailpit')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

  async function workspace(info: Parameters<typeof newAccount>[0]) {
    const { db, must } = await backend()
    const owner = await newAccount(info, 'Olivia Owner')
    const approver = await newAccount(info, 'Abel Approver')
    const proposer = await newAccount(info, 'Pia Proposer')
    const name = `E2E Email ${RUN}-${info.retry}`
    const org = must(await db.from('organization').insert({ name, created_by: owner.id, time_zone: 'UTC' }).select('id').single(), 'make the workspace') as { id: string }
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email },
      { org_id: org.id, user_id: approver.id, role: 'approver', display_name: approver.name, email: approver.email },
      { org_id: org.id, user_id: proposer.id, role: 'approver', display_name: proposer.name, email: proposer.email },
    ]), 'add its people')
    return { owner, approver, proposer, org, name, db, must }
  }
  type Workspace = Awaited<ReturnType<typeof workspace>>

  /** A change to a document of its own, waiting on one approver, sent as the server sends one: the approver is told at once */
  async function sendChange(w: Workspace, ref: string, approver: Person) {
    const doc = w.must(await w.db.from('document').insert({
      org_id: w.org.id, title: `Refund handling ${ref}`, status: 'draft', current_version: 0, created_by: w.owner.id, owner_user_id: w.owner.id,
    }).select('id').single(), `the document of ${ref}`) as { id: string }
    const rev = w.must(await w.db.from('revision').insert({
      org_id: w.org.id, ref, title: `Check refunds weekly ${ref}`, kind: 'document', status: 'pending', proposed_by: w.proposer.id, document_id: doc.id,
      base_version: 0, before: '', after: '## 1. Refunds\n\nChecked weekly.', rationale: 'Monthly is too late',
      sections: [{ number: '1', heading: 'Refunds', depth: 2, body: 'Checked weekly.' }],
    }).select('id').single(), `send ${ref}`) as { id: string }
    w.must(await w.db.from('approval').insert({ org_id: w.org.id, revision_id: rev.id, stage: 1, stage_label: 'Step 1', mode: 'all', approver_user_id: approver.id }), `route ${ref}`)
    const notice = w.must(await w.db.from('notification').select('id, link').eq('org_id', w.org.id).eq('user_id', approver.id).eq('ref', ref).single(), `the notice of ${ref}`) as { id: string; link: string }
    return { revisionId: rev.id, notice }
  }

  const emailJobOf = async (w: Workspace, noticeId: string) =>
    (await w.db.from('job').select('id, status, run_after, last_error').eq('kind', 'notification_email').contains('payload', { notification_id: noticeId })).data!

  /** The five minutes are up: the queued emails of the workspace are due now */
  const dueNow = async (w: Workspace) =>
    w.must(await w.db.from('job').update({ run_after: new Date().toISOString() }).eq('org_id', w.org.id).eq('kind', 'notification_email').eq('status', 'queued').select('id'), 'make the emails due')

  /** The background work, run as the open app runs it for its workspace */
  async function runBackgroundWork(page: Page, w: Workspace) {
    const r = await ask(page, '/api/jobs/run', await tokenOf(page), { orgId: w.org.id })
    expect(r.status, r.body).toBe(200)
  }

  async function as(browser: Browser, who: Person, path = '/') {
    const page = await (await browser.newContext()).newPage()
    await signIn(page, who, path)
    return page
  }

  test('a notification nobody reads comes by email, and the email’s Unsubscribe link turns that kind off without a sign-in', async ({ page, browser }, info) => {
    test.setTimeout(120_000)
    test.skip(!(await mailpitUp()), 'The local stack’s Mailpit isn’t running')
    const w = await workspace(info)
    try {
      const { notice } = await sendChange(w, 'REV-9301', w.approver)
      // Queued for five minutes on, in case it's read in Sopee first
      const [job] = await emailJobOf(w, notice.id)
      expect(job).toMatchObject({ status: 'queued' })
      expect(Date.parse(job!.run_after) - Date.now()).toBeGreaterThan(4 * 60_000)
      expect(await mailTo(w.approver.email)).toEqual([])

      await dueNow(w)
      const owner = await as(browser, w.owner, '/')
      await runBackgroundWork(owner, w)
      await expect.poll(async () => (await mailTo(w.approver.email)).length, { timeout: 20_000 }).toBe(1)
      const [mail] = await mailTo(w.approver.email)
      expect(mail!.Subject).toBe(`[${w.name}] “Check refunds weekly REV-9301” is waiting for your approval`)
      const message = await (await fetch(`${MAIL_URL}/api/v1/message/${mail!.ID}`)).json() as { Text: string; HTML: string }
      expect(message.Text).toContain(`View it in Sopee: `)
      expect(message.Text).toContain(`${notice.link}?workspace=${w.org.id}`)
      expect(message.Text).toContain('You’re receiving this because it’s your turn to approve this change.')
      const headers = await (await fetch(`${MAIL_URL}/api/v1/message/${mail!.ID}/headers`)).json() as Record<string, string[]>
      expect(headers['List-Unsubscribe-Post']).toEqual(['List-Unsubscribe=One-Click'])
      const unsubscribe = /<([^>]+)>/.exec(headers['List-Unsubscribe']![0]!)![1]!
      expect(unsubscribe).toMatch(/\/unsubscribe\?t=[0-9a-f]{64}&kind=approval$/)
      expect((await w.db.from('notification').select('emailed_at').eq('id', notice.id).single()).data!.emailed_at).toBeTruthy()
      // Run again, nothing more is sent
      await runBackgroundWork(owner, w)
      expect(await mailTo(w.approver.email)).toHaveLength(1)

      // Opening the link changes nothing until the button is pressed; no sign-in needed
      const visitor = await (await browser.newContext()).newPage()
      await visitor.goto(new URL(unsubscribe).pathname + new URL(unsubscribe).search)
      await expect(visitor.getByRole('heading', { name: 'Unsubscribe from these emails?' })).toBeVisible()
      await expect(visitor.getByText(`You’ll stop getting emails about “Waiting for your approval” from ${w.name}.`)).toBeVisible()
      expect((await w.db.from('notification_setting').select('email').eq('user_id', w.approver.id).eq('org_id', w.org.id).eq('kind', 'approval').maybeSingle()).data).toBeNull()
      await visitor.getByRole('button', { name: 'Unsubscribe' }).click()
      await expect(visitor.getByRole('heading', { name: 'You’re unsubscribed' })).toBeVisible()
      expect((await w.db.from('notification_setting').select('email').eq('user_id', w.approver.id).eq('org_id', w.org.id).eq('kind', 'approval').single()).data!.email).toBe(false)
      await visitor.reload()
      await expect(visitor.getByRole('heading', { name: 'You’re already unsubscribed' })).toBeVisible()

      // The next one still comes under the bell, but no email is queued for it
      const next = await sendChange(w, 'REV-9302', w.approver)
      expect(await emailJobOf(w, next.notice.id)).toEqual([])

      // A mail app's own one-click POST, and links that aren't real
      const oneClick = await page.request.post(unsubscribe, { form: { 'List-Unsubscribe': 'One-Click' } })
      expect(oneClick.status()).toBe(200)
      const wrong = await page.request.post(unsubscribe.replace(/t=[0-9a-f]{4}/, 't=0000'), { form: { 'List-Unsubscribe': 'One-Click' } })
      expect(wrong.status()).toBe(404)
      await visitor.goto('/unsubscribe?t=nope&kind=approval')
      await expect(visitor.getByRole('heading', { name: 'This unsubscribe link isn’t valid' })).toBeVisible()
    } finally {
      await w.db.from('organization').delete().eq('id', w.org.id)
    }
  })

  test('a notification read in Sopee in time isn’t emailed, and the account page turns each kind’s email on and off', async ({ browser }, info) => {
    test.setTimeout(120_000)
    test.skip(!(await mailpitUp()), 'The local stack’s Mailpit isn’t running')
    const w = await workspace(info)
    try {
      const { notice } = await sendChange(w, 'REV-9303', w.approver)
      w.must(await w.db.from('notification').update({ read_at: new Date().toISOString() }).eq('id', notice.id).select('id'), 'read it in Sopee')
      await dueNow(w)
      const approver = await as(browser, w.approver, '/')
      await runBackgroundWork(approver, w)
      const [job] = await emailJobOf(w, notice.id)
      expect(job).toMatchObject({ status: 'done', last_error: null })
      expect(await mailTo(w.approver.email)).toEqual([])

      // An email's settings link opens the account page in the email's workspace
      await approver.goto(`/account?workspace=${w.org.id}#notifications`)
      await expect(approver).toHaveURL(/\/account#notifications$/)
      const section = approver.getByRole('region', { name: 'Notifications' })
      const box = section.getByRole('checkbox', { name: 'Email: Waiting for your approval' })
      await expect(box).toBeChecked()
      await expect(box).toBeEnabled()
      await box.uncheck()
      await expect.poll(async () => (await w.db.from('notification_setting').select('email').eq('user_id', w.approver.id).eq('org_id', w.org.id).eq('kind', 'approval').maybeSingle()).data?.email).toBe(false)
      await approver.reload()
      await expect(section.getByRole('checkbox', { name: 'Email: Waiting for your approval' })).not.toBeChecked()
      await expect(section.getByRole('checkbox', { name: 'Email: A new version to read' })).toBeChecked()
      await section.getByRole('checkbox', { name: 'Email: Waiting for your approval' }).check()
      await expect.poll(async () => (await w.db.from('notification_setting').select('email').eq('user_id', w.approver.id).eq('org_id', w.org.id).eq('kind', 'approval').single()).data!.email).toBe(true)
    } finally {
      await w.db.from('organization').delete().eq('id', w.org.id)
    }
  })
})
