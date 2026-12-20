import { expect, test, type Page } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

/** Connects through the stand-in's sign-in page, which the dev server serves in place of Google's and Notion's */
async function connect(page: Page, provider: 'google_docs' | 'notion', name: string) {
  await page.goto(`/integrations/${provider}`)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.waitForURL(/\/_standin\//)
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByText(`Connected to ${name}.`)).toBeVisible()
}

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Connects to the dev server’s stand-ins for Google and Notion')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

  async function workspace(info: Parameters<typeof newAccount>[0]) {
    const { db, must } = await backend()
    const owner = await newAccount(info, 'E2E Imports owner')
    const org = must(await db.from('organization').insert({ name: `E2E imports ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
    must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'make them its owner')
    must(await db.from('department').insert({ org_id: org.id, name: 'Operations', code: 'OPS', created_by: owner.id }), 'a department')
    return { owner, org, db }
  }
  const integrationOf = async (db: Awaited<ReturnType<typeof backend>>['db'], orgId: string, provider: string) =>
    (await db.from('integration').select('id, status, account_label, integration_credential(access_token, refresh_token, expires_at)').eq('org_id', orgId).eq('provider', provider).maybeSingle()).data as
      { id: string; status: string; account_label: string; integration_credential: { access_token: string; refresh_token: string | null; expires_at: string | null } } | null

  test('a Google Doc is imported as a draft, after its expired access is renewed', async ({ page }, info) => {
    test.setTimeout(120_000)
    const { owner, org, db } = await workspace(info)
    try {
      await signIn(page, owner, '/library/upload')
      await expect(page.getByRole('link', { name: 'Connect them' })).toBeVisible()
      await connect(page, 'google_docs', 'Google Docs')
      const connected = await integrationOf(db, org.id, 'google_docs')
      expect(connected).toMatchObject({ status: 'connected', account_label: 'ops.lead@example.com' })
      expect(connected!.integration_credential.refresh_token).toBeTruthy()

      // An hour later Google's access token has run out: Sopee renews it before listing
      await db.from('integration_credential').update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('integration_id', connected!.id)
      await page.getByRole('link', { name: 'Import from Google Docs' }).click()
      const dialog = page.getByRole('dialog', { name: 'Import from Google Docs' })
      await expect(dialog.getByRole('button', { name: /Warehouse Receiving Procedure/ })).toBeVisible()
      await expect(dialog.getByRole('button', { name: /Import$/ })).toHaveCount(3)
      const renewed = await integrationOf(db, org.id, 'google_docs')
      expect(renewed!.integration_credential.access_token).not.toBe(connected!.integration_credential.access_token)
      expect(Date.parse(renewed!.integration_credential.expires_at!)).toBeGreaterThan(Date.now())

      await dialog.getByRole('searchbox').fill('escalation')
      await expect(dialog.getByRole('button', { name: /Import$/ })).toHaveCount(1)
      await dialog.getByRole('button', { name: /Customer Escalation Policy/ }).click()
      await expect(dialog).toHaveCount(0)
      await expect(page.getByLabel('Title')).toHaveValue('Customer Escalation Policy')
      await expect(page.getByText('Google Docs', { exact: true })).toBeVisible()
      await expect(page.getByText('3 found')).toBeVisible()
      await page.getByRole('button', { name: 'Import and edit' }).click()
      await page.waitForURL(/\/library\/[0-9a-f-]{36}\?edit=1/)

      const { data: doc } = await db.from('document').select('id, title, status').eq('org_id', org.id).single()
      expect(doc).toMatchObject({ title: 'Customer Escalation Policy', status: 'draft' })
      const { data: audit } = await db.from('audit_event').select('detail').eq('org_id', org.id).eq('action', 'document.created').single()
      expect(audit!.detail).toMatchObject({ origin: 'import:google_docs' })
    } finally {
      await db.from('organization').delete().eq('id', org.id)
    }
  })

  test('a Notion page comes in with what was left out, and a revoked connection asks for reconnecting', async ({ page }, info) => {
    test.setTimeout(120_000)
    const { owner, org, db } = await workspace(info)
    try {
      await signIn(page, owner, '/integrations/notion')
      await page.getByRole('button', { name: 'Connect' }).click()
      await page.waitForURL(/\/_standin\//)
      await page.getByRole('button', { name: 'Cancel' }).click()
      await expect(page.getByText('Connection cancelled. Nothing was connected.')).toBeVisible()
      expect(await integrationOf(db, org.id, 'notion')).toBeNull()

      await connect(page, 'notion', 'Notion')
      await page.goto('/library/upload')
      await page.getByRole('button', { name: 'Notion' }).click()
      const dialog = page.getByRole('dialog', { name: 'Import from Notion' })
      await dialog.getByRole('button', { name: /Returns & Exchanges Playbook/ }).click()
      await expect(dialog).toHaveCount(0)
      await expect(page.getByText('Pages inside it weren’t imported: “Old returns notes”.', { exact: false })).toBeVisible()
      await expect(page.getByText('1 picture or file was left out', { exact: false })).toBeVisible()
      await expect(page.locator('.ProseMirror table')).toContainText('A new gift card')
      await page.getByRole('button', { name: 'Import and edit' }).click()
      await page.waitForURL(/\/library\/[0-9a-f-]{36}\?edit=1/)
      expect((await db.from('document').select('title').eq('org_id', org.id).single()).data).toEqual({ title: 'Returns & Exchanges Playbook' })

      // Someone removes Sopee's access in Notion
      const integ = await integrationOf(db, org.id, 'notion')
      await db.from('integration_credential').update({ access_token: 'test_revoked' }).eq('integration_id', integ!.id)
      await page.goto('/library/upload')
      await page.getByRole('button', { name: 'Notion' }).click()
      await expect(page.getByRole('dialog').getByRole('alert')).toContainText('An admin needs to reconnect it')
      await expect.poll(async () => (await integrationOf(db, org.id, 'notion'))?.status).toBe('reconnect')

      await page.goto('/integrations/notion')
      await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible()
      await page.getByRole('button', { name: 'Disconnect' }).click()
      await page.getByRole('alertdialog', { name: 'Disconnect Notion?' }).getByRole('button', { name: 'Disconnect' }).click()
      await expect(page.getByText('Notion disconnected')).toBeVisible()
      await expect.poll(async () => integrationOf(db, org.id, 'notion')).toBeNull()
    } finally {
      await db.from('organization').delete().eq('id', org.id)
    }
  })
})
