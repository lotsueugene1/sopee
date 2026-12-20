import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { expect, test as setup, type Browser } from '@playwright/test'
import { ACCOUNTS, BASE_URL, LOCAL, MEMBERS_WORKSPACE, WORKSPACES, stateFile, type Project } from './target.ts'
import { OWN_ACCOUNT_PREFIX, signIn, type Account } from './accounts.ts'

/** Where the app keeps the chosen workspace (ORG_KEY in app/composables/useSopee.ts) */
const ORG_KEY = 'sopee:org'

/** A new password on every local run, so nothing needs to be kept anywhere */
const freshPassword = () => randomBytes(18).toString('base64url')

/** Against a deployed environment there is no seed: sign in as E2E_EMAIL with E2E_PASSWORD */
function deployedAccount(): Account {
  const { E2E_EMAIL: email, E2E_PASSWORD: password } = process.env
  if (email && password) return { email, password }
  throw new Error('Set E2E_EMAIL and E2E_PASSWORD to the account the tests sign in with on this environment')
}

/** Rebuilds a test workspace from the seed (no AI calls) owned by the test account, and returns its
 * id. The seed also sets the account's password. */
function seedWorkspace(name: string, account: Account): string {
  const out = execFileSync(process.execPath, ['scripts/seed-demo.ts', '--reset'], {
    encoding: 'utf8',
    env: { ...process.env, SEED_ORG_NAME: name, DEMO_EMAIL: account.email, DEMO_PASSWORD: account.password },
  })
  const id = /^seeded ".*" \(([0-9a-f-]{36})\)/m.exec(out)?.[1]
  if (!id) throw new Error(`The seed did not report the "${name}" workspace:\n${out}`)
  return id
}

/** The member account, an approver in the members workspace; also removes accounts a stopped run left behind */
async function seedMember(workspaceId: string): Promise<Account> {
  const { admin, db, ensureUser, must } = await import('../../scripts/backend.ts')
  const leftover = must(await admin.listUsers({ limit: 100, search: { field: 'email', value: OWN_ACCOUNT_PREFIX, operator: 'starts_with' } }), 'find the tests’ leftover accounts') as { users: { id: string; email: string }[] }
  for (const u of leftover.users) must(await admin.deleteUser({ userId: u.id }), `remove ${u.email}`)
  const member = { email: ACCOUNTS.member, password: freshPassword() }
  const memberId = await ensureUser(member.email, 'E2E Member', member.password)
  must(await db.from('org_member').insert({
    org_id: workspaceId, user_id: memberId, role: 'approver', display_name: 'E2E Member', email: member.email, title: 'Support Agent', team: 'Support',
  }), 'add the member')
  return member
}

async function keepSession(browser: Browser, name: 'member', account: Account, workspaceId: string, workspace: string) {
  const context = await browser.newContext({ baseURL: BASE_URL })
  const page = await context.newPage()
  await signIn(page, account)
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [ORG_KEY, workspaceId] as const)
  await page.reload()
  await expect(page.getByRole('button', { name: `${workspace} workspace menu` })).toBeVisible()
  await context.storageState({ path: stateFile(name) })
  await context.close()
}

setup('sign in', async ({ page, browser }) => {
  setup.setTimeout(120_000)
  const owner = LOCAL ? { email: ACCOUNTS.owner, password: freshPassword() } : deployedAccount()
  const workspaceIds: Partial<Record<Project, string>> = {}
  if (LOCAL) for (const project of Object.keys(WORKSPACES) as Project[]) workspaceIds[project] = seedWorkspace(WORKSPACES[project], owner)
  const membersId = LOCAL ? seedWorkspace(MEMBERS_WORKSPACE, owner) : null

  await signIn(page, owner)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

  for (const project of Object.keys(WORKSPACES) as Project[]) {
    const id = workspaceIds[project]
    if (id) {
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [ORG_KEY, id] as const)
      await page.reload()
      await expect(page.getByRole('button', { name: `${WORKSPACES[project]} workspace menu` })).toBeVisible()
    }
    await page.context().storageState({ path: stateFile(project) })
  }

  // Deployed environments have no member test account: those tests run locally only
  if (!LOCAL) return
  const member = await seedMember(membersId!)
  await keepSession(browser, 'member', member, membersId!, MEMBERS_WORKSPACE)
})
