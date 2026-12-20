import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

test('an admin deletes a department with no documents once they confirm, and one with documents can’t be deleted', async ({ page }, info) => {
  test.setTimeout(120_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Departments owner')
  const org = must(await db.from('organization').insert({ name: `E2E departments ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'make them its owner')
    const [finance, legal] = must(await db.from('department').insert([
      { org_id: org.id, name: 'Finance', code: 'FIN', created_by: owner.id },
      { org_id: org.id, name: 'Legal', code: 'LEG', created_by: owner.id },
    ]).select('id, code').order('code'), 'two departments') as { id: string; code: string }[]
    must(await db.from('document').insert({ org_id: org.id, title: `E2E contracts ${RUN}`, status: 'draft', current_version: 0, created_by: owner.id, owner_user_id: owner.id, department_id: legal!.id }), 'a document in Legal')

    await signIn(page, owner, '/settings?tab=organization')
    await expect(page.getByRole('button', { name: 'Legal has documents, so it can’t be deleted' })).toBeDisabled()
    await page.getByRole('button', { name: 'Delete Finance' }).click()
    const ask = page.getByRole('alertdialog', { name: 'Delete Finance?' })
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(ask).toHaveCount(0)
    expect((await db.from('department').select('id').eq('id', finance!.id)).data).toHaveLength(1)

    await page.getByRole('button', { name: 'Delete Finance' }).click()
    await ask.getByRole('button', { name: 'Delete department' }).click()
    await expect(page.getByText('Finance deleted')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Delete Finance' })).toHaveCount(0)
    await expect.poll(async () => (await db.from('department').select('id').eq('id', finance!.id)).data?.length).toBe(0)
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
})
