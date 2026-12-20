import { expect, test, type Page } from '@playwright/test'
import { LOCAL } from './target.ts'
import { ask, tokenOf } from './requests.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)
const DAY = 86_400_000

const sidebarCount = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Training/ })
const step = (page: Page, number: string) => page.getByTestId(`training-step-${number}`)

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

test('an owner builds a training from published documents, assigns it to a team, and its members read it through to completed, while others never see it', async ({ page }, info) => {
  test.setTimeout(240_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Training owner')
  const approver = await newAccount(info, 'E2E Training approver')
  const reader = await newAccount(info, 'E2E Training reader')
  const outsider = await newAccount(info, 'E2E Training outsider')
  const joiner = await newAccount(info, 'E2E Training joiner')
  const org = must(await db.from('organization').insert({ name: `E2E training ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('department').insert({ org_id: org.id, name: 'Support', code: 'SUP', created_by: owner.id }), 'the team')
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email, team: '' },
      { org_id: org.id, user_id: approver.id, role: 'approver', display_name: approver.name, email: approver.email, team: 'Support' },
      { org_id: org.id, user_id: reader.id, role: 'viewer', display_name: reader.name, email: reader.email, team: 'support ' },
      { org_id: org.id, user_id: outsider.id, role: 'viewer', display_name: outsider.name, email: outsider.email, team: '' },
      { org_id: org.id, user_id: joiner.id, role: 'viewer', display_name: joiner.name, email: joiner.email, team: '' },
    ]), 'fill the workspace')
    const made = must(await db.from('document').insert(['Greeting', 'Refunds', 'Draft only'].map((t) => ({
      org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title: `E2E ${t} ${RUN}`,
      status: t === 'Draft only' ? 'draft' : 'published', current_version: t === 'Draft only' ? 0 : 1,
    }))).select('id, number, title, status'), 'documents') as { id: string; number: string; title: string; status: string }[]
    const [greeting, refunds, draft] = ['Greeting', 'Refunds', 'Draft only'].map((t) => made.find((d) => d.title.startsWith(`E2E ${t} `))!)
    must(await db.from('document_version').insert([greeting!, refunds!].map((d) => ({ org_id: org.id, document_id: d.id, version: 1, markdown: `## 1. Purpose\n\n${d.title}.`, label: '1.0', effective_on: '2026-01-15', created_by: owner.id }))), 'their versions')
    must(await db.from('document_section').insert([greeting!, refunds!].map((d) => ({ org_id: org.id, document_id: d.id, ordinal: 0, number: '1', heading: 'Purpose', depth: 2, body: `${d.title}.` }))), 'their sections')

    // The owner starts one, picks the published documents in order, and sets it up
    await signIn(page, owner, '/training')
    await page.getByRole('button', { name: 'New training' }).first().click()
    await page.getByLabel('Title').fill(`E2E Support basics ${RUN}`)
    await page.getByRole('button', { name: 'Create' }).click()
    await expect(page).toHaveURL(/\/training\/[0-9a-f-]{36}\/manage$/)
    const trainingId = page.url().split('/').at(-2)!
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled()
    await page.getByRole('button', { name: 'Add document' }).click()
    await page.getByPlaceholder('Find a published document').fill(RUN)
    await expect(page.getByRole('option', { name: new RegExp(draft!.title) })).toHaveCount(0)
    await page.getByRole('option', { name: new RegExp(greeting!.title) }).click()
    await expect(step(page, greeting!.number)).toBeVisible()
    await page.getByRole('option', { name: new RegExp(refunds!.title) }).click()
    await page.keyboard.press('Escape')
    await expect(step(page, refunds!.number)).toBeVisible()
    // Reordered from the handle with the keyboard, and back
    await page.getByRole('button', { name: `Reorder ${refunds!.number}: drag, or press the up and down arrow keys` }).press('ArrowUp')
    await expect.poll(async () => (must(await db.from('training_step').select('document_id').eq('training_id', trainingId).order('position'), 'its steps') as { document_id: string }[]).map((s) => s.document_id)).toEqual([refunds!.id, greeting!.id])
    await page.getByRole('button', { name: `Reorder ${refunds!.number}: drag, or press the up and down arrow keys` }).press('ArrowDown')
    await expect.poll(async () => (must(await db.from('training_step').select('document_id').eq('training_id', trainingId).order('position'), 'its steps') as { document_id: string }[]).map((s) => s.document_id)).toEqual([greeting!.id, refunds!.id])
    await page.getByRole('tab', { name: 'Settings' }).click()
    await page.getByLabel('Due').fill('14')
    await page.getByLabel('Due').press('Enter')
    await page.getByRole('switch', { name: 'Complete in order' }).click()
    await expect.poll(async () => must(await db.from('training').select('due_days, in_order, status').eq('id', trainingId).single(), 'the training')).toEqual({ due_days: 14, in_order: true, status: 'draft' })

    // Assigned to the team while a draft: nobody has it until it's published
    await page.getByRole('button', { name: 'Assign' }).first().click()
    const dialog = page.getByRole('dialog', { name: `Assign E2E Support basics ${RUN}` })
    await dialog.getByRole('button', { name: 'Add people, teams or roles' }).click()
    await page.getByRole('option', { name: /Support team/ }).click()
    await page.keyboard.press('Escape')
    await dialog.getByRole('button', { name: 'Assign' }).click()
    await page.getByRole('tab', { name: /People/ }).click()
    await expect(page.getByText('They’re assigned when you publish it.')).toBeVisible()
    expect(must(await db.from('training_enrollment').select('user_id').eq('training_id', trainingId), 'assignments')).toEqual([])
    await page.getByRole('button', { name: 'Publish' }).click()
    const people = page.getByRole('region', { name: 'People' })
    await expect(people.locator('tbody tr')).toHaveCount(2)
    await expect(people).toContainText(approver.name)
    await expect(people).toContainText(reader.name)
    await expect(people).not.toContainText(outsider.name)

    // The reader has it on their list, due in 14 days, and reads it in order
    await page.context().clearCookies()
    await signIn(page, reader, '/training')
    await expect(sidebarCount(page)).toContainText('1')
    await expect(page.getByRole('tab', { name: /All trainings/ })).toHaveCount(0)
    const row = page.getByRole('row', { name: new RegExp(`E2E Support basics ${RUN}`) })
    await expect(row).toContainText('Not started')
    await expect(row).toContainText('0 of 2')
    const due = new Date(Date.now() + 14 * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    await expect(row).toContainText(due)
    await row.getByRole('link').click()
    await expect(step(page, refunds!.number)).toContainText('Cannot start yet')
    await expect(step(page, refunds!.number).getByRole('link')).toHaveCount(0)
    await step(page, greeting!.number).getByRole('link', { name: `Read ${greeting!.number}` }).click()
    const banner = page.getByTestId('training-banner')
    await expect(page).toHaveURL(new RegExp(`/training/${trainingId}/${greeting!.number}$`))
    await expect(page.getByRole('heading', { level: 1, name: `E2E Greeting ${RUN}` })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(`TrainingE2E Support basics ${RUN}${greeting!.number} E2E Greeting ${RUN}`)
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Training/ })).toHaveAttribute('aria-current', 'page')
    const confirm = page.getByTestId('read-confirm')
    await expect(banner).toContainText(`Part of your training, E2E Support basics ${RUN}. Read it to the end`)
    await expect(banner.getByRole('button')).toHaveCount(0)
    await confirm.getByRole('button', { name: 'I’ve read it' }).click()
    await expect(confirm).toContainText('You’ve read this. 1 of 2 done')
    await expect(banner).toContainText('You’ve read it.')
    await confirm.getByRole('link', { name: `Next: ${refunds!.number}` }).click()
    await expect(page).toHaveURL(new RegExp(`/training/${trainingId}/${refunds!.number}$`))
    await confirm.getByRole('button', { name: 'I’ve read it' }).click()
    await expect(confirm).toContainText('You’ve read this. 2 of 2 done')
    await confirm.getByRole('link', { name: 'Back to the training' }).click()
    await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible()
    await expect(sidebarCount(page)).not.toContainText('1')
    const signed = must(await db.from('document_acknowledgment').select('document_id, version, signed_name').eq('user_id', reader.id).order('acknowledged_at'), 'their readings') as { document_id: string }[]
    expect(signed).toEqual([{ document_id: greeting!.id, version: 1, signed_name: reader.name }, { document_id: refunds!.id, version: 1, signed_name: reader.name }])
    await page.goto('/training?show=completed')
    await expect(page.getByRole('row', { name: new RegExp(`E2E Support basics ${RUN}`) })).toContainText('Completed')

    // Someone outside the team never sees it, and a document outside their training can't be confirmed
    await page.context().clearCookies()
    await signIn(page, outsider, '/training')
    await expect(page.getByRole('heading', { name: 'You’re all caught up' })).toBeVisible()
    await page.goto(`/training/${trainingId}`)
    await expect(page.getByRole('heading', { name: 'That training isn’t assigned to you' })).toBeVisible()
    await page.goto(`/training/${trainingId}/manage`)
    await expect(page.getByRole('heading', { name: 'That training no longer exists' })).toBeVisible()
    await page.goto(`/training/${trainingId}/${greeting!.number}`)
    await expect(page.getByRole('heading', { level: 1, name: `E2E Greeting ${RUN}` })).toBeVisible()
    await expect(page.getByTestId('training-banner')).toHaveCount(0)
    const outsiderToken = await tokenOf(page)
    const refused = await ask(page, `/api/documents/${greeting!.id}/acknowledge`, outsiderToken, { orgId: org.id, version: 1 })
    expect(refused.status).toBe(409)
    // An approver who doesn't own it can't change it
    await page.context().clearCookies()
    await signIn(page, approver, `/training/${trainingId}`)
    await expect(page.getByRole('heading', { level: 1, name: `E2E Support basics ${RUN}` })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Assign' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Manage' })).toHaveCount(0)
    await expect(page.getByLabel('Due')).toHaveCount(0)
    const notTheirs = await ask(page, `/api/trainings/${trainingId}/save`, await tokenOf(page), { orgId: org.id, title: 'Taken over' })
    expect(notTheirs.status).toBe(403)
    // Under Training a document is only for reading, even for someone who can edit it in the Library
    await page.goto(`/training/${trainingId}/${greeting!.number}`)
    await expect(page.getByTestId('training-banner')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: `E2E Greeting ${RUN}` })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Details' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Edit/ })).toHaveCount(0)
    await page.goto(`/library/${greeting!.id}`)
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Details' })).toBeVisible()

    // Whoever joins the team later is assigned it too
    must(await db.from('org_member').update({ team: 'Support' }).eq('org_id', org.id).eq('user_id', joiner.id), 'join the team')
    await expect.poll(async () => (must(await db.from('training_enrollment').select('user_id').eq('training_id', trainingId), 'assignments') as { user_id: string }[]).map((e) => e.user_id).sort()).toEqual([approver.id, reader.id, joiner.id].sort())

    // Unassigning the team takes the unfinished assignments and keeps the finished one
    await page.context().clearCookies()
    // Its owner isn't taking it, so it opens where it's managed
    await signIn(page, owner, `/training/${trainingId}`)
    await expect(page).toHaveURL(new RegExp(`/training/${trainingId}/manage$`))
    await page.getByRole('tab', { name: /People/ }).click()
    await page.getByRole('button', { name: 'Stop assigning it to Support team' }).click()
    await expect.poll(async () => (must(await db.from('training_enrollment').select('user_id').eq('training_id', trainingId), 'assignments') as { user_id: string }[]).map((e) => e.user_id)).toEqual([reader.id])
    await expect(page.getByRole('region', { name: 'People' }).locator('tbody tr')).toHaveCount(1)

    const actions = (must(await db.from('audit_event').select('action').eq('org_id', org.id).like('action', 'training.%'), 'its audit') as { action: string }[]).map((e) => e.action)
    for (const a of ['training.created', 'training.updated', 'training.assigned', 'training.published', 'training.unassigned']) expect(actions, a).toContain(a)
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
})
