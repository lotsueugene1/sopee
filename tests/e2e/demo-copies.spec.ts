import { expect, test, type Browser, type Page } from '@playwright/test'
import { tokenOf } from './requests.ts'
import { LOCAL, localSetting } from './target.ts'

/*
 * Each visitor who opens the demo without signing in gets a guest account and a private copy of the
 * demo workspace (server/utils/demo-copies.ts). These make copies in the local database and delete
 * them, with their guest accounts, when they finish.
 */
const backend = () => import('../../scripts/backend.ts')
const GUEST = /@visitors\.sopee\.invalid$/

test.describe('a private copy of the demo for each visitor', () => {
  test.skip(!LOCAL, 'Makes and deletes demo copies in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project')
  test.use({ storageState: { cookies: [], origins: [] } })

  const copies: string[] = []
  test.afterEach(async () => {
    const { db, admin } = await backend()
    for (const id of copies.splice(0)) {
      const { data } = await db.from('organization').select('created_by').eq('id', id).maybeSingle()
      await db.from('organization').delete().eq('id', id).eq('demo_copy', true)
      if (!data?.created_by) continue
      const { count } = await db.from('organization').select('id', { count: 'exact', head: true }).eq('created_by', data.created_by)
      if (!count) await admin.deleteUser({ userId: data.created_by })
    }
  })

  /** Opens the demo in a browser of its own, as a new visitor, and returns the copy it opened */
  async function visit(browser: Browser): Promise<{ page: Page; orgId: string }> {
    const page = await (await browser.newContext()).newPage()
    await page.goto('/')
    await expect(page.getByTestId('demo-copy-banner')).toBeVisible({ timeout: 30_000 })
    const orgId = await page.evaluate(() => localStorage.getItem('sopee:org'))
    expect(orgId).toBeTruthy()
    copies.push(orgId!)
    return { page, orgId: orgId! }
  }

  const template = async () => {
    const { db } = await backend()
    return (await db.from('organization').select('id').eq('name', 'VECINTI').eq('demo_copy', false).order('created_at').limit(1).single()).data!.id as string
  }
  const held = async (orgId: string, ref: string) => {
    const { db } = await backend()
    return (await db.from('decision').select('confirmed_at').eq('org_id', orgId).eq('ref', ref).single()).data!.confirmed_at === null
  }

  test('two visitors get copies of their own, and what one does stays in theirs', async ({ browser }) => {
    const source = await template()
    const a = await visit(browser)
    const b = await visit(browser)
    expect(new Set([a.orgId, b.orgId, source]).size).toBe(3)
    const { db } = await backend()
    const orgs = (await db.from('organization').select('id, demo_copy, members_locked, created_by').in('id', [a.orgId, b.orgId])).data!
    expect(orgs.every((o) => o.demo_copy && !o.members_locked)).toBe(true)
    expect(orgs[0]!.created_by).not.toBe(orgs[1]!.created_by)
    // One person runs a copy, so its approval rules let them approve what they send
    const rules = (await db.from('approval_workflow').select('graph').eq('org_id', a.orgId).is('document_id', null).single()).data!
    expect((rules.graph as { settings?: { selfApproval?: string } }).settings?.selfApproval).toBe('allow')

    // Sample data says so
    await a.page.goto('/decisions')
    await expect(a.page.getByTestId('sample-pill').first()).toBeVisible()

    // A held sample decision, confirmed in one copy, is still held in the other and in the template
    await a.page.goto('/decisions/DEC-1028')
    await a.page.getByRole('button', { name: 'Confirm decision' }).click()
    await expect(a.page.getByText(/^Confirmed by /)).toBeVisible()
    expect(await held(a.orgId, 'DEC-1028')).toBe(false)
    expect(await held(b.orgId, 'DEC-1028')).toBe(true)
    expect(await held(source, 'DEC-1028')).toBe(true)
  })

  test('a copy holds every row of the template, and points only at itself', async () => {
    const { db, admin } = await backend()
    const source = await template()
    const guest = await admin.createUser({ email: `visitor-e2e-${Date.now().toString(36)}@visitors.sopee.invalid`, password: `pw-${Math.random()}`, name: 'Visitor' })
    const userId = guest.data!.user!.id
    const { data: copy, error } = await db.rpc('copy_demo_workspace', { p_source: source, p_owner: userId, p_owner_email: 'visitor@visitors.sopee.invalid', p_expires_at: new Date(Date.now() + 86400_000).toISOString() })
    expect(error).toBeNull()
    copies.push(copy as string)

    const count = async (table: string, org: string) => (await db.from(table as 'decision').select('*', { count: 'exact', head: true }).eq('org_id', org)).count ?? 0
    for (const table of ['org_member', 'department', 'document', 'document_section', 'document_version', 'conversation', 'message', 'decision', 'decision_evidence', 'revision', 'approval', 'meeting', 'training', 'training_enrollment', 'training_certificate', 'document_chunk', 'audit_event']) {
      expect(await count(table, copy as string), table).toBe(await count(table, source))
    }
    // Every reference between its rows stays inside it
    const ids = async (table: 'document' | 'revision' | 'decision' | 'message', org: string) => new Set(((await db.from(table).select('id').eq('org_id', org)).data ?? []).map((r) => r.id))
    const [docs, revs, decs, msgs] = await Promise.all([ids('document', copy as string), ids('revision', copy as string), ids('decision', copy as string), ids('message', copy as string)])
    const revisions = (await db.from('revision').select('document_id, decision_id').eq('org_id', copy as string)).data!
    expect(revisions.every((r) => docs.has(r.document_id) && (!r.decision_id || decs.has(r.decision_id)))).toBe(true)
    const sections = (await db.from('document_section').select('document_id, last_revision_id').eq('org_id', copy as string)).data!
    expect(sections.every((s) => docs.has(s.document_id) && (!s.last_revision_id || revs.has(s.last_revision_id)))).toBe(true)
    const evidence = (await db.from('decision_evidence').select('message_id').eq('org_id', copy as string)).data!
    expect(evidence.every((e) => msgs.has(e.message_id))).toBe(true)
    // The visitor takes the template owner's place; nobody else changes
    const owners = (await db.from('org_member').select('user_id, email').eq('org_id', copy as string).eq('role', 'owner')).data!
    expect(owners).toEqual([{ user_id: userId, email: 'visitor@visitors.sopee.invalid' }])
  })

  test('starting over swaps the copy for a fresh one and deletes the old', async ({ browser }) => {
    const { page, orgId } = await visit(browser)
    await page.goto('/decisions/DEC-1028')
    await page.getByRole('button', { name: 'Confirm decision' }).click()
    await expect(page.getByText(/^Confirmed by /)).toBeVisible()

    await page.getByTestId('demo-start-over').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Start over' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sopee:org'))).not.toBe(orgId)
    const fresh = (await page.evaluate(() => localStorage.getItem('sopee:org')))!
    copies.push(fresh)
    await expect(page.getByTestId('try-it')).toContainText('Step 1 of 4')
    const { db } = await backend()
    expect((await db.from('organization').select('id').eq('id', orgId).maybeSingle()).data).toBeNull()
    expect(await held(fresh, 'DEC-1028')).toBe(true)
  })

  test('an expired copy is deleted with its guest account by the scheduled run', async ({ request }) => {
    const secret = localSetting('CRON_SECRET')
    test.skip(!secret, 'Needs CRON_SECRET in .env, as the scheduled run sends it')
    const entered = await (await request.post('/api/demo/enter', { data: {} })).json() as { email: string; orgId: string; copy: boolean }
    expect(entered.copy).toBe(true)
    expect(entered.email).toMatch(GUEST)
    copies.push(entered.orgId)
    const { db, findUser } = await backend()
    await db.from('organization').update({ demo_expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', entered.orgId)

    const run = await (await request.post('/api/jobs/run', { data: {}, headers: { authorization: `Bearer ${secret}` } })).json() as { expiredCopies?: number }
    expect(run.expiredCopies).toBeGreaterThanOrEqual(1)
    expect((await db.from('organization').select('id').eq('id', entered.orgId).maybeSingle()).data).toBeNull()
    expect(await findUser(entered.email)).toBeNull()
  })

  test('the whole loop: add a transcript, see it held, confirm it, publish the change', async ({ browser }) => {
    test.slow() // Sopee's AI reads the meeting and finds the procedure it changes (Amazon Bedrock)
    const { page } = await visit(browser)
    const tray = page.getByTestId('try-it')
    await tray.getByRole('link', { name: 'Add the sample' }).click()
    const dialog = page.getByRole('dialog')
    await expect(page.locator('#tr-text')).toHaveValue(/^Sarah Kim:/)
    await dialog.getByRole('checkbox').check()
    await dialog.getByRole('button', { name: /^Add/ }).last().click()
    await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/)

    await page.getByRole('link', { name: 'Home' }).first().click()
    const confirm = tray.getByRole('link', { name: /^Confirm DEC-/ })
    await expect(confirm).toBeVisible({ timeout: 120_000 })
    await confirm.click()
    await expect(page.getByText(/No decision authority rule lets Michael Osei/)).toBeVisible()
    await page.getByRole('button', { name: 'Confirm decision' }).click()
    await page.getByRole('button', { name: 'Find affected SOPs' }).click()
    await page.getByRole('button', { name: /^Draft \d+ changes?/ }).click({ timeout: 120_000 })
    await page.getByRole('button', { name: 'Create change request' }).click({ timeout: 120_000 })
    await expect(page).toHaveURL(/\/review\/REV-/)

    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Admin override' }).click()
    const override = page.getByRole('dialog', { name: 'Admin override' })
    await override.getByLabel(/Why can/).fill('Trying Sopee on my own: the approvers are sample people.')
    await override.getByRole('button', { name: /Override/ }).last().click()
    await expect(page.getByText(/Published as version/).first()).toBeVisible()

    await page.getByRole('link', { name: 'Home' }).first().click()
    await expect(tray).toContainText('Done: the procedure changed')
  })

  test('a change across documents publishes together after one Admin override', async ({ browser, request }) => {
    const { page, orgId } = await visit(browser)
    const { db } = await backend()
    // One section from each of two documents with nothing waiting for approval
    const waiting = new Set((await db.from('revision').select('document_id').eq('org_id', orgId).in('status', ['pending', 'changes_requested'])).data!.map((r) => r.document_id))
    const docs = (await db.from('document').select('id, document_section(id, body)').eq('org_id', orgId).eq('status', 'published').order('number')).data!
      .filter((d) => !waiting.has(d.id) && d.document_section.length).slice(0, 2)
    expect(docs).toHaveLength(2)
    const made = await request.post('/api/change-sets', {
      headers: { authorization: `Bearer ${await tokenOf(page)}` },
      data: {
        orgId, title: 'Shipping damage photos', changeType: 'procedure', effectiveOn: null,
        items: docs.map((d) => ({ sectionId: d.document_section[0]!.id, after: `${d.document_section[0]!.body}\n\nShipping-damage claims up to $100 need no customer photo.` })),
      },
    })
    expect(made.ok(), await made.text()).toBe(true)
    const { ref } = await made.json() as { ref: string }

    await page.goto(`/review/${ref}`)
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Admin override' }).click()
    const override = page.getByRole('dialog', { name: 'Admin override' })
    await expect(override).toContainText('all 2 changes together')
    await override.getByLabel(/Why can/).fill('Trying Sopee on my own: the approvers are sample people.')
    await override.getByRole('button', { name: /Override/ }).last().click()
    await expect(page.getByText('Published 2 documents together')).toBeVisible({ timeout: 30_000 })
    expect((await db.from('change_set').select('status').eq('org_id', orgId).eq('ref', ref).single()).data!.status).toBe('published')
  })

  test('naming a voice in a recording credits its lines and checks its decisions again', async ({ browser }) => {
    const { page, orgId } = await visit(browser)
    const { db } = await backend()
    const meeting = (await db.from('meeting').select('id, conversation_id').eq('org_id', orgId).eq('title', 'Vendor onboarding sync').single()).data!
    const line = (await db.from('message').select('id').eq('conversation_id', meeting.conversation_id!).eq('author_name', 'Speaker 5').single()).data!
    // A decision the unnamed voice made: no rule can clear "Speaker 5", so it waits for someone to confirm it
    const { id: _id, ref: _ref, ...like } = (await db.from('decision').select('*').eq('org_id', orgId).limit(1).single()).data!
    const made = (await db.from('decision').insert({
      ...like, ref: 'DEC-1999', conversation_id: meeting.conversation_id!, decided_message_id: line.id, kind: 'decision', status: 'detected',
      summary: 'Speaker 5 updates the vendor intake form once the procurement change is approved.', detail: '', superseded_by: null,
      decided_by_user_id: null, decided_by_name: 'Speaker 5', decided_by_title: '', confirmed_at: null, confirmed_by: null,
      authority: 'unclear', authority_reason: 'Speaker 5 isn’t a member of this workspace.', impacted_teams: ['Operations'], change_type: 'procedure',
    }).select('id').single()).data!

    await page.goto(`/meetings/${meeting.id}`)
    await page.getByTestId('speaker').filter({ hasText: 'Speaker 5' }).getByTestId('name-speaker').click()
    const dialog = page.getByRole('alertdialog', { name: 'Who is Speaker 5?' })
    await dialog.getByText('Nothing chosen').click()
    await page.keyboard.type('Linda')
    await page.getByRole('option', { name: /Linda Park/ }).click()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId('speaker').filter({ hasText: 'Speaker 5' })).toHaveCount(0)

    const after = (await db.from('decision').select('decided_by_name, decided_by_user_id, authority, summary').eq('id', made.id).single()).data!
    expect(after).toMatchObject({ decided_by_name: 'Linda Park', authority: 'authorized' })
    expect(after.decided_by_user_id).toBeTruthy()
    expect(after.summary).toMatch(/^Linda Park updates/)
    expect((await db.from('message').select('author_name, author_user_id').eq('id', line.id).single()).data).toMatchObject({ author_name: 'Linda Park', author_user_id: after.decided_by_user_id })
    // The template keeps its unnamed voice for the next visitor
    const source = await template()
    const kept = (await db.from('meeting').select('conversation_id').eq('org_id', source).eq('title', 'Vendor onboarding sync').single()).data!
    expect((await db.from('message').select('id').eq('conversation_id', kept.conversation_id!).eq('author_name', 'Speaker 5')).data).toHaveLength(1)
  })
})
