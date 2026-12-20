import { expect, test, type Browser, type Page } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn, type Account } from './accounts.ts'
import { dataApi, tokenOf } from './requests.ts'

/*
 * Notifications and reminders, in a workspace of the test's own. Each event reaches the people who
 * have to act and nobody else, never whoever caused it; people see, open and mark only their own.
 * Changes are sent the way the server sends them (a revision with its approval rows), then approved,
 * sent back and rejected the way people do: through the database function the review page calls,
 * with each person's own session.
 */

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications, / })

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

  type Person = Account & { id: string; name: string }
  async function workspace(info: Parameters<typeof newAccount>[0], label: string) {
    const { db, must } = await backend()
    const owner = await newAccount(info, 'Olivia Owner')
    const approver = await newAccount(info, 'Abel Approver')
    const proposer = await newAccount(info, 'Pia Proposer')
    const org = must(await db.from('organization').insert({ name: `E2E ${label} ${RUN}`, created_by: owner.id, time_zone: 'UTC' }).select('id').single(), 'make the workspace') as { id: string }
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email },
      { org_id: org.id, user_id: approver.id, role: 'approver', display_name: approver.name, email: approver.email },
      { org_id: org.id, user_id: proposer.id, role: 'approver', display_name: proposer.name, email: proposer.email },
    ]), 'add its people')
    const dept = must(await db.from('department').insert({ org_id: org.id, name: 'Support', code: 'SUP', created_by: owner.id }).select('id').single(), 'a department') as { id: string }
    const doc = must(await db.from('document').insert({
      org_id: org.id, title: 'Refund handling', department_id: dept.id, status: 'draft', current_version: 0, created_by: owner.id, owner_user_id: owner.id,
    }).select('id').single(), 'a document') as { id: string }
    return { owner, approver, proposer, org, doc, db, must }
  }

  /** A change sent for approval, as the server sends one: the revision, then its steps */
  async function sendChange(w: Awaited<ReturnType<typeof workspace>>, ref: string, steps: Person[][]) {
    const rev = w.must(await w.db.from('revision').insert({
      org_id: w.org.id, ref, title: 'Check refunds weekly', kind: 'document', status: 'pending', proposed_by: w.proposer.id, document_id: w.doc.id,
      base_version: 0, before: '', after: '## 1. Refunds\n\nChecked weekly.', rationale: 'Monthly is too late',
      sections: [{ number: '1', heading: 'Refunds', depth: 2, body: 'Checked weekly.' }],
    }).select('id').single(), `send ${ref}`) as { id: string }
    w.must(await w.db.from('approval').insert(steps.flatMap((people, n) => people.map((p) => ({
      org_id: w.org.id, revision_id: rev.id, stage: n + 1, stage_label: `Step ${n + 1}`, mode: 'all', approver_user_id: p.id,
    })))), `route ${ref}`)
    return rev.id
  }

  const noticesOf = async (w: Awaited<ReturnType<typeof workspace>>, who: Person) =>
    (await w.db.from('notification').select('kind, event, ref, title, actor_label, detail, link, read_at, created_at')
      .eq('org_id', w.org.id).eq('user_id', who.id).order('created_at', { ascending: false })).data!

  async function act(page: Page, revisionId: string, action: 'approve' | 'request_changes' | 'reject', note?: string) {
    const r = await dataApi(page, await tokenOf(page), 'rpc/act_on_revision', { method: 'POST', body: { p_revision: revisionId, p_action: action, p_note: note ?? null } })
    expect(r.status, r.body).toBe(200)
    return JSON.parse(r.body) as string
  }

  async function as(browser: Browser, who: Person, path = '/') {
    const page = await (await browser.newContext()).newPage()
    await signIn(page, who, path)
    return page
  }

  test('each step’s approvers hear when it’s their turn, the proposer hears what was decided, and nobody hears of their own action', async ({ page, browser }, info) => {
    test.setTimeout(120_000)
    const w = await workspace(info, 'Notifications')
    try {
      const rev = await sendChange(w, 'REV-9101', [[w.approver], [w.owner]])

      // Only the first step's approver hears, from the proposer: not the second step yet, nor the proposer
      const first = await noticesOf(w, w.approver)
      expect(first.map((n) => [n.kind, n.title, n.actor_label, n.link, n.read_at])).toEqual([['approval', 'Check refunds weekly', 'Pia Proposer', '/review/REV-9101', null]])
      expect(first[0]!.detail).toEqual({ step: 'Step 1' })
      expect(await noticesOf(w, w.owner)).toEqual([])
      expect(await noticesOf(w, w.proposer)).toEqual([])

      // The approver sees it on the bell, opens it, and it's read
      await signIn(page, w.approver, '/')
      await expect(bell(page)).toHaveAccessibleName('Notifications, 1 unread')
      await bell(page).click()
      const panel = page.getByRole('dialog', { name: 'Notifications' })
      const item = panel.getByRole('link', { name: /“Check refunds weekly” is waiting for your approval/ })
      await expect(item).toContainText('REV-9101 · Step 1 · from Pia Proposer')
      await item.click()
      await expect(page).toHaveURL(/\/review\/REV-9101$/)
      await expect(bell(page)).toHaveAccessibleName('Notifications, none unread')
      await expect.poll(async () => (await noticesOf(w, w.approver))[0]!.read_at).not.toBeNull()

      // Marked unread again from the panel, then all read
      await bell(page).click()
      await panel.getByRole('button', { name: /^Mark as unread: / }).click()
      await expect(bell(page)).toHaveAccessibleName('Notifications, 1 unread')
      await panel.getByRole('button', { name: 'Mark all as read' }).click()
      await expect(bell(page)).toHaveAccessibleName('Notifications, none unread')
      await expect.poll(async () => (await noticesOf(w, w.approver))[0]!.read_at).not.toBeNull()
      await page.keyboard.press('Escape')

      // Nobody else can read or mark another person's notifications
      const token = await tokenOf(page)
      const others = await dataApi(page, token, `notification?select=id&org_id=eq.${w.org.id}&user_id=neq.${w.approver.id}`)
      expect(JSON.parse(others.body)).toEqual([])

      // The approver approves: the owner is told it's their turn, from the approver; the approver isn't told of it
      expect(await act(page, rev, 'approve')).toBe('pending')
      const owners = await noticesOf(w, w.owner)
      expect(owners.map((n) => [n.kind, n.actor_label, n.detail])).toEqual([['approval', 'Abel Approver', { step: 'Step 2' }]])
      expect((await noticesOf(w, w.approver)).map((n) => n.kind)).toEqual(['approval'])

      // The owner asks for changes: the proposer hears, with the note
      const owner = await as(browser, w.owner, '/')
      await act(owner, rev, 'request_changes', 'Say who covers holidays')
      expect((await noticesOf(w, w.proposer)).map((n) => [n.kind, n.actor_label, n.detail])).toEqual([['changes_requested', 'Olivia Owner', { note: 'Say who covers holidays' }]])

      // The proposer edits the draft: every approval starts again, so the first step's turn comes round
      // again, unread at the top and from the proposer; the owner hears when it reaches them again
      w.must(await w.db.from('notification').update({ read_at: new Date().toISOString() }).eq('user_id', w.owner.id).select('id'), 'owner reads it')
      w.must(await w.db.from('revision').update({ after: '## 1. Refunds\n\nChecked weekly. Holidays: the team lead.' }).eq('id', rev).select('id'), 'edit after changes')
      const again = await noticesOf(w, w.approver)
      expect(again.map((n) => [n.kind, n.actor_label, n.read_at])).toEqual([['approval', 'Pia Proposer', null]])
      expect((await noticesOf(w, w.owner)).map((n) => n.read_at === null)).toEqual([false])
      expect(await act(page, rev, 'approve')).toBe('pending')
      expect((await noticesOf(w, w.owner)).map((n) => [n.kind, n.actor_label, n.read_at])).toEqual([['approval', 'Abel Approver', null]])

      // The owner rejects it: the proposer hears with the reason; the approver of the step before hears nothing more
      expect(await act(owner, rev, 'reject', 'Weekly is too often')).toBe('rejected')
      const outcome = (await noticesOf(w, w.proposer))[0]!
      expect([outcome.kind, outcome.event, outcome.actor_label, outcome.detail]).toEqual(['outcome', 'rejected', 'Olivia Owner', { note: 'Weekly is too often' }])
      expect((await noticesOf(w, w.approver)).map((n) => n.kind)).toEqual(['approval'])
      expect((await noticesOf(w, w.owner)).map((n) => n.kind)).toEqual(['approval'])

      // The proposer sees both under the bell, newest first
      const proposer = await as(browser, w.proposer, '/')
      await expect(bell(proposer)).toHaveAccessibleName('Notifications, 2 unread')
      await bell(proposer).click()
      const lines = proposer.getByRole('dialog', { name: 'Notifications' }).getByRole('listitem')
      await expect(lines.nth(0)).toContainText('Olivia Owner rejected “Check refunds weekly”')
      await expect(lines.nth(0)).toContainText('“Weekly is too often”')
      await expect(lines.nth(1)).toContainText('Olivia Owner asked for changes to “Check refunds weekly”')

      // A decision someone may not make reaches those who may confirm it, never its maker
      const conv = w.must(await w.db.from('conversation').insert({ org_id: w.org.id, source: 'slack', channel: '#support', started_at: new Date().toISOString() }).select('id').single(), 'a conversation') as { id: string }
      const dec = w.must(await w.db.from('decision').insert({
        org_id: w.org.id, conversation_id: conv.id, ref: 'DEC-9101', summary: 'Refunds over $500 need two approvers', status: 'detected', confidence: 0.9, kind: 'decision', decided_by_user_id: w.approver.id, decided_by_name: w.approver.name,
      }).select('id').single(), 'a decision') as { id: string }
      w.must(await w.db.rpc('notify_decision_review', { p_decision: dec.id, p_people: [w.owner.id, w.approver.id] }), 'tell confirmers')
      expect((await noticesOf(w, w.owner))[0]).toMatchObject({ kind: 'decision', ref: 'DEC-9101', link: '/decisions/DEC-9101', detail: { maker: 'Abel Approver' } })
      expect((await noticesOf(w, w.approver)).map((n) => n.kind)).toEqual(['approval'])
    } finally {
      await w.db.from('organization').delete().eq('id', w.org.id)
    }
  })

  test('a document that asks to be read tells each member once per version, and a newer version’s notice replaces an unread one for an older version', async () => {
    const w = await workspace(test.info(), 'Read notices')
    try {
      const notices = async (who: Person) => (await w.db.from('notification').select('detail, read_at').eq('org_id', w.org.id).eq('user_id', who.id).eq('kind', 'acknowledge')).data!
      // Published with a read confirmation: everyone but whoever published it is asked
      w.must(await w.db.from('document').update({ status: 'published', current_version: 1, requires_acknowledgment: true }).eq('id', w.doc.id), 'publish version 1')
      expect((await notices(w.approver)).map((n) => n.detail)).toEqual([{ version: 1 }])
      // The approver reads their notice; the proposer leaves theirs unread
      w.must(await w.db.from('notification').update({ read_at: new Date().toISOString() }).eq('org_id', w.org.id).eq('user_id', w.approver.id), 'read it')
      // Two versions in a row, as a change request that changes two of its sections publishes them
      w.must(await w.db.from('document').update({ current_version: 2 }).eq('id', w.doc.id), 'publish version 2')
      w.must(await w.db.from('document').update({ current_version: 3 }).eq('id', w.doc.id), 'publish version 3')
      expect((await notices(w.proposer)).map((n) => n.detail)).toEqual([{ version: 3 }])
      const approver = await notices(w.approver)
      expect(approver.filter((n) => !n.read_at).map((n) => n.detail)).toEqual([{ version: 3 }])
      expect(approver.filter((n) => n.read_at).map((n) => n.detail)).toEqual([{ version: 1 }])
    } finally {
      await w.db.from('organization').delete().eq('id', w.org.id)
    }
  })

  test('people are reminded of what still waits on them, as often as the workspace chooses, and an admin can send them at once', async ({ page }, info) => {
    test.setTimeout(120_000)
    const w = await workspace(info, 'Reminders')
    try {
      await sendChange(w, 'REV-9201', [[w.approver]])
      // Told two days ago
      const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString()
      w.must(await w.db.from('notification').update({ created_at: twoDaysAgo, read_at: twoDaysAgo }).eq('user_id', w.approver.id).select('id'), 'told earlier')
      w.must(await w.db.from('approval').update({ notified_at: twoDaysAgo }).eq('approver_user_id', w.approver.id).select('id'), 'turn told earlier')

      // The owner sets reminders to every day in Settings, and sends them now
      await signIn(page, w.owner, '/settings')
      await expect(page.getByRole('button', { name: 'Send reminders now' })).toBeVisible()
      await page.getByRole('button', { name: /^Remind people of what’s waiting on them: / }).click()
      await page.getByRole('option', { name: /^Every day(\s|$)/ }).click()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('button', { name: 'Send reminders now' })).toHaveCount(0)
      await page.locator('button[form="doccontrol-form"]').click()
      await expect(page.getByText('Document control saved')).toBeVisible()
      await expect.poll(async () => (await w.db.from('organization').select('reminder_days').eq('id', w.org.id).single()).data!.reminder_days).toBe(1)
      await expect(page.locator('#dc-remind-hint')).toContainText('hear again every day under the bell until it’s done')

      await page.getByRole('button', { name: 'Send reminders now' }).click()
      await expect(page.getByText('Reminded people of 1 thing still waiting on them')).toBeVisible()
      const reminded = (await noticesOf(w, w.approver))[0]!
      expect([reminded.kind, reminded.read_at, reminded.actor_label, reminded.detail]).toEqual(['approval', null, 'Pia Proposer', { step: 'Step 1', reminder: true }])
      // Pressed again, nobody hears twice inside the workspace's day
      await page.getByRole('button', { name: 'Send reminders now' }).click()
      await expect(page.getByText('Nothing is due a reminder yet: everyone was told within the last day')).toBeVisible()
      const { data: audit } = await w.db.from('audit_event').select('detail').eq('org_id', w.org.id).eq('action', 'reminders.sent').order('at')
      expect(audit!.map((a) => a.detail)).toEqual([{ reminded: 1 }, { reminded: 0 }])

      // The approver sees it as a reminder
      const approver = await (await page.context().browser()!.newContext()).newPage()
      await signIn(approver, w.approver, '/')
      await expect(bell(approver)).toHaveAccessibleName('Notifications, 1 unread')
      await bell(approver).click()
      await expect(approver.getByRole('dialog', { name: 'Notifications' })).toContainText('Reminder: “Check refunds weekly” is waiting for your approval')

      // On their own, reminders go on weekday mornings from 9:00 in the workspace's time zone, once a day
      const at = (iso: string) => w.db.rpc('send_reminders', { p_org: w.org.id, p_at: iso })
      const saturday = '2030-01-05T10:00:00Z' // a Saturday
      expect((await at(saturday)).data).toBe(0)
      expect((await at('2030-01-07T08:30:00Z')).data).toBe(0) // Monday, before 9:00
      expect((await at('2030-01-07T09:15:00Z')).data).toBe(1)
      expect((await at('2030-01-07T15:00:00Z')).data).toBe(0) // the same day again
      expect((await at('2030-01-08T09:15:00Z')).data).toBe(1) // the next day, a day after the last
      // Set to never, nobody is reminded
      w.must(await w.db.from('organization').update({ reminder_days: 0 }).eq('id', w.org.id).select('id'), 'never')
      expect((await at('2030-01-09T09:15:00Z')).data).toBe(0)
    } finally {
      await w.db.from('organization').delete().eq('id', w.org.id)
    }
  })
})
