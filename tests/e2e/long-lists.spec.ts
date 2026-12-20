import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

// The Data API answers at most 1,000 rows a request, so each list must be read a page at a time
test.skip(!LOCAL, 'Makes its own workspace in the local database')
test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes over 2,000 rows')

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)
const MANY = 1005

// Signed in as its own owner, not the desktop project's
test.use({ storageState: { cookies: [], origins: [] } })
test.afterEach(removeOwnAccounts)

test('a workspace with more than 1,000 decisions and departments lists every one of them', async ({ page }, info) => {
  test.setTimeout(90_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Long Lists')
  const org = must(await db.from('organization').insert({ name: `E2E long lists ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'make them its owner')
    const conv = must(await db.from('conversation').insert({ org_id: org.id, source: 'slack', channel: '#e2e-long-lists' }).select('id').single(), 'conversation') as { id: string }
    const at = Date.now() - 60 * 60 * 1000
    must(await db.from('decision').insert(Array.from({ length: MANY }, (_, i) => ({
      org_id: org.id, ref: `DEC-${i + 1}`, conversation_id: conv.id, summary: `E2E decision ${i + 1}`, confidence: 0.9, status: 'detected', detected_at: new Date(at + i * 1000).toISOString(),
    }))), 'decisions')
    must(await db.from('department').insert(Array.from({ length: MANY }, (_, i) => ({ org_id: org.id, name: `E2E department ${i + 1}`, code: `D${String(i + 1).padStart(4, '0')}`, created_by: owner.id }))), 'departments')

    await signIn(page, owner, '/decisions')
    await expect(page.getByText(`${MANY} found in conversations`)).toBeVisible()
    await page.goto('/settings')
    await expect(page.getByText(`${MANY} · each gives its documents their number`)).toBeVisible()
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
