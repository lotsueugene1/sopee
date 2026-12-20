import { randomBytes } from 'node:crypto'
import type { Page, TestInfo } from '@playwright/test'

export type Account = { email: string; password: string }

/** Signs in on the sign-in page and waits to leave it */
export async function signIn(page: Page, account: Account, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : '/login')
  await page.locator('#email').fill(account.email)
  await page.locator('#password').fill(account.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
}

/** What accounts of a test's own start with: the setup removes any a stopped run left behind */
export const OWN_ACCOUNT_PREFIX = 'e2e-own-'
const made: string[] = []

/** A new account for this test; call removeOwnAccounts after each test that makes one */
export async function newAccount(info: TestInfo, name = 'E2E Own'): Promise<Account & { id: string; name: string }> {
  const { ensureUser } = await import('../../scripts/backend.ts')
  const email = `${OWN_ACCOUNT_PREFIX}${info.project.name}-${randomBytes(4).toString('hex')}@example.com`
  const password = randomBytes(18).toString('base64url')
  const id = await ensureUser(email, name, password)
  made.push(id)
  return { id, email, password, name }
}

/** Removes the accounts this test made */
export async function removeOwnAccounts() {
  const { admin, must } = await import('../../scripts/backend.ts')
  for (const userId of made.splice(0)) {
    const r = await admin.deleteUser({ userId })
    if (r.error?.status !== 404) must(r, 'remove the test’s account')
  }
}
