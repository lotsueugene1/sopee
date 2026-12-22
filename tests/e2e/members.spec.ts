import { expect, test, type Page } from '@playwright/test'
import { ACCOUNTS, LOCAL, MEMBERS_WORKSPACE, stateFile } from './target.ts'
import { dataApi, subjectOf, tokenOf } from './requests.ts'
import { choose } from './details.ts'

// The seed's open changes: REV-4271 waits on Michael Osei alone, REV-4275 is held by Daniel Reyes' request
// for changes, REV-4279 waits on Aisha Bello alone, REV-4287 on Priya Nair ("any one of") then Linda Park.
test.skip(!LOCAL, 'The workspace these change exists only in the local setup')
test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it removes people from a workspace')
test.describe.configure({ mode: 'serial' })

/** ORG_KEY in app/composables/useSopee.ts */
const ORG_KEY = 'sopee:org'

const backend = () => import('../../scripts/backend.ts')

async function workspace(): Promise<string> {
  const { db } = await backend()
  return (await db.from('organization').select('id').eq('name', MEMBERS_WORKSPACE).single()).data!.id
}

/** Opens pages in the members workspace, whichever one the session was in */
async function useWorkspace(page: Page) {
  const id = await workspace()
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [ORG_KEY, id] as const)
}

async function approvals(ref: string) {
  const { db } = await backend()
  const org = await workspace()
  const rev = (await db.from('revision').select('id, status').eq('org_id', org).eq('ref', ref).single()).data!
  const rows = (await db.from('approval').select('id, stage, stage_label, mode, action, note, approver_user_id').eq('revision_id', rev.id).order('stage')).data!
  const members = (await db.from('org_member').select('user_id, display_name').eq('org_id', org)).data!
  const nameOf = new Map(members.map((m) => [m.user_id, m.display_name]))
  return { id: rev.id, status: rev.status, rows: rows.map((r) => ({ ...r, who: nameOf.get(r.approver_user_id) ?? 'Former member' })) }
}

const approverLine = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Review', exact: true }).locator('li:not(:has(li))').filter({ hasText: name })
const stepHeading = (page: Page, label: string) =>
  page.getByRole('region', { name: 'Review', exact: true }).locator('ol > li > p').filter({ hasText: label })

async function removeMember(page: Page, name: string) {
  await page.goto('/settings?tab=members')
  await page.getByRole('button', { name: `Remove ${name}` }).click()
  return page.getByRole('alertdialog', { name: `Remove ${name}?` })
}

test('removing someone takes them out of the workspace', async ({ page }) => {
  await useWorkspace(page)
  const dialog = await removeMember(page, 'Sarah Kim')
  await expect(dialog).toContainText(`They lose access to ${MEMBERS_WORKSPACE} right away.`)
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Sarah Kim was removed')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Sarah Kim' })).toHaveCount(0)

  const { db, findUser } = await backend()
  const sarah = await findUser('sarah.kim@example.com')
  expect((await db.from('org_member').select('user_id').eq('org_id', await workspace()).eq('user_id', sarah!.id)).data).toEqual([])
})

test('removing someone says which changes wait on them, and a step nobody else can approve goes to the admins', async ({ page }) => {
  await useWorkspace(page)
  const dialog = await removeMember(page, 'Michael Osei')
  await expect(dialog).toContainText('REV-4271 is waiting on their approval. The other approvers on that step can still approve it; if there are none, any owner or admin can.')
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Michael Osei was removed')).toBeVisible()

  await page.goto('/review/REV-4271')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const gone = approverLine(page, 'Michael Osei')
  await expect(gone).toContainText('Not needed')
  await expect(gone).toContainText('No longer in this workspace')
  await expect(page.getByRole('region', { name: 'Review', exact: true })).not.toContainText('Former member')
  await expect(stepHeading(page, 'Admin approval')).toContainText('any one of')
  for (const admin of ['James Chen', 'Linda Park']) await expect(approverLine(page, admin)).toContainText('Pending')
  await expect(approverLine(page, '(you)')).toContainText('Pending')
  await expect(page.getByRole('region', { name: 'Review', exact: true }).getByText('0/1 approved')).toBeVisible()

  await page.getByRole('region', { name: 'Review', exact: true }).getByRole('button', { name: 'Approve & publish' }).click()
  await expect(page.getByRole('region', { name: 'Review', exact: true }).getByText('Every approver signed off.')).toBeVisible()
  expect((await approvals('REV-4271')).status).toBe('published')

  await page.goto('/audit')
  const entry = page.getByRole('row').filter({ hasText: 'changed the approvers of' }).filter({ hasText: 'Michael Osei is no longer in this workspace' })
  await expect(entry).toContainText('Sopee')
  await expect(entry).toContainText('“SOP owner” goes to the owners and admins')
})

test('making someone a viewer drops them from a step that someone else on it can still approve', async ({ page }) => {
  const { db, findUser, must } = await backend()
  const rev = await approvals('REV-4279')
  const tom = await findUser('tom.alvarez@example.com')
  must(await db.from('approval').insert({
    org_id: await workspace(), revision_id: rev.id, stage: 1, stage_label: 'SOP owner', mode: 'all', approver_user_id: tom!.id,
  }), 'put Tom on the step too')

  await useWorkspace(page)
  await page.goto('/settings?tab=members')
  await choose(page, 'Access for Aisha Bello', 'Viewer')
  await expect(page.getByText('Aisha Bello is now a viewer. REV-4279 is waiting on their approval.')).toBeVisible()

  await page.goto('/review/REV-4279')
  const aisha = approverLine(page, 'Aisha Bello')
  await expect(aisha).toContainText('Not needed')
  await expect(aisha).toContainText('Now a viewer')
  await expect(approverLine(page, 'Tom Alvarez')).toContainText('Pending')
  // Tom can still approve, so no admin step is added
  await expect(stepHeading(page, 'Admin approval')).toHaveCount(0)
  await expect(page.getByText(/As an admin you can approve for Tom Alvarez with Admin override in the .* menu\. It needs a reason\./)).toBeVisible()
})

test('a request for changes from someone who left holds the draft until it is edited, then their step goes to the admins', async ({ page }) => {
  await useWorkspace(page)
  const dialog = await removeMember(page, 'Daniel Reyes')
  // Nothing waits on their approval: they asked for changes, and that request stands
  await expect(dialog).not.toContainText('waiting on their approval')
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Daniel Reyes was removed')).toBeVisible()

  await page.goto('/review/REV-4275')
  const request = approverLine(page, 'Daniel Reyes')
  await expect(request).toContainText('Changes requested')
  await expect(request).toContainText('Former member')
  await expect(request).toContainText('to match the DPA wording.')
  await expect(stepHeading(page, 'Admin approval')).toHaveCount(0)

  // Editing the draft answers the request; they can't approve the new text, so the admins are asked
  const review = page.getByRole('region', { name: 'Review', exact: true })
  await review.getByRole('button', { name: 'Edit draft' }).click()
  await page.locator('[contenteditable="true"] p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Personal data is handled under the DPA.')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(stepHeading(page, 'Admin approval')).toContainText('any one of')
  const former = approverLine(page, 'Daniel Reyes')
  await expect(former).toContainText('Not needed')
  await expect(former).toContainText('No longer in this workspace')
  await expect(approverLine(page, '(you)')).toContainText('Pending')
  const after = await approvals('REV-4275')
  expect(after.status).toBe('pending')
  expect(after.rows.filter((r) => r.action === 'pending').every((r) => r.stage_label === 'Admin approval' && r.mode === 'any')).toBe(true)
})

test('a step handed to the admins can’t be approved by anyone else', async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateFile('member') })
  const page = await context.newPage()
  await useWorkspace(page)
  await page.goto('/review/REV-4275')
  const review = page.getByRole('region', { name: 'Review', exact: true })
  await expect(review.getByRole('button', { name: /^Waiting for / })).toBeDisabled()
  await expect(review.getByRole('button', { name: /^Approve/ })).toHaveCount(0)

  const rev = await approvals('REV-4275')
  const refused = await dataApi(page, await tokenOf(page), 'rpc/act_on_revision', { method: 'POST', body: { p_revision: rev.id, p_action: 'approve' } })
  expect(refused.status).toBe(403)
  expect(refused.body).toContain('it is not your turn to approve this revision')
  expect((await approvals('REV-4275')).rows.filter((r) => r.action === 'approved')).toEqual([])
  await context.close()
})

test('the names of people who left are the workspace’s to read, and nobody’s to change', async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateFile('member') })
  const page = await context.newPage()
  await useWorkspace(page)
  await page.goto('/')
  const org = await workspace()
  const token = await tokenOf(page)
  const names = [{ name: 'Daniel Reyes' }, { name: 'Michael Osei' }, { name: 'Sarah Kim' }]
  expect(JSON.parse((await dataApi(page, token, `former_member?select=name&org_id=eq.${org}&order=name`)).body)).toEqual(names)
  const tries = [
    await dataApi(page, token, 'former_member', { method: 'POST', body: { org_id: org, user_id: subjectOf(token), name: 'Made up' } }),
    await dataApi(page, token, `former_member?org_id=eq.${org}`, { method: 'PATCH', body: { name: 'Someone else' } }),
    await dataApi(page, token, `former_member?org_id=eq.${org}`, { method: 'DELETE' }),
  ]
  expect(tries.map((t) => t.status)).toEqual([403, 403, 403])
  await context.close()

  const { db } = await backend()
  expect((await db.from('former_member').select('name').eq('org_id', org).order('name')).data).toEqual(names)
})

test('leaving says which changes wait on you, and the step goes on with the others on it', async ({ browser }) => {
  const { db, findUser, must } = await backend()
  const rev = await approvals('REV-4287')
  const member = await findUser(ACCOUNTS.member)
  must(await db.from('approval').insert({
    org_id: await workspace(), revision_id: rev.id, stage: 1, stage_label: 'Finance review', mode: 'any', approver_user_id: member!.id,
  }), 'put the member on the Finance review step')

  const context = await browser.newContext({ storageState: stateFile('member') })
  const page = await context.newPage()
  await useWorkspace(page)
  await page.goto('/account')
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  const dialog = page.getByRole('alertdialog', { name: `Leave ${MEMBERS_WORKSPACE}?` })
  await expect(dialog).toContainText('REV-4287 is waiting on your approval. The other approvers on that step can still approve it; if there are none, any owner or admin can.')
  await dialog.getByRole('button', { name: 'Leave' }).click()
  await expect(page).toHaveURL(/\/onboarding$/)
  // Former members are visible only to members, which they no longer are
  const seen = await dataApi(page, await tokenOf(page), `former_member?select=name&org_id=eq.${await workspace()}`)
  expect(JSON.parse(seen.body)).toEqual([])
  await context.close()

  const after = await approvals('REV-4287')
  const theirs = after.rows.find((r) => r.approver_user_id === member!.id)!
  expect(theirs).toMatchObject({ action: 'skipped', note: 'E2E Member is no longer in this workspace' })
  expect(after.rows.find((r) => r.who === 'Priya Nair')).toMatchObject({ stage: 1, action: 'pending' })
  expect(after.rows.some((r) => r.stage_label === 'Admin approval')).toBe(false)
  expect((await db.from('former_member').select('name').eq('org_id', await workspace()).eq('user_id', member!.id)).data).toEqual([{ name: 'E2E Member' }])
})
