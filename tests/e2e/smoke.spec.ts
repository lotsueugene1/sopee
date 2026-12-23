import { expect, test, type Page } from '@playwright/test'
import { LOCAL, WORKSPACES, type Project } from './target.ts'

/** Every signed-in page with a fixed address, and the heading it opens on */
const ROUTES: Array<[path: string, heading: RegExp]> = [
  ['/', /^good (morning|afternoon|evening)\b/i],
  ['/decisions', /^decisions$/i],
  ['/decisions/DEC-1042', /^reduce the refund window to 14 days\b/i],
  ['/review', /^change requests$/i],
  ['/review/REV-4287', /^update refund window to 14 days$/i],
  ['/library', /^library$/i],
  ['/library/upload', /^import a document$/i],
  ['/meetings', /^meetings$/i],
  ['/agent', /^sopee agent$/i],
  ['/analytics', /^analytics$/i],
  ['/audit', /^audit log$/i],
  ['/integrations', /^integrations$/i],
  ['/integrations/slack', /^slack$/i],
  ['/settings', /^organization$/i],
  ['/settings?tab=workflows', /^approval rules$/i],
  ['/settings?tab=authority', /^decision authority$/i],
  ['/settings?tab=members', /^members$/i],
  ['/account', /^your account$/i],
]

/** Console errors, Vue warnings (hydration mismatches included) and uncaught exceptions. */
function collectProblems(page: Page) {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    const text = m.text()
    if (m.type() === 'error' || (m.type() === 'warning' && /\[Vue warn\]|hydration/i.test(text))) problems.push(`${m.type()}: ${text}`)
  })
  return problems
}

for (const [path, heading] of ROUTES) {
  test(`renders ${path} without console problems`, async ({ page }) => {
    const problems = collectProblems(page)
    const res = await page.goto(path)
    expect(res?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(heading)
    await page.waitForLoadState('networkidle')
    expect(problems).toEqual([])
  })
}

// Pages whose address is an id the seed makes fresh each run: reached the way people reach them
test('a document opens from the library', async ({ page }) => {
  const problems = collectProblems(page)
  await page.goto('/library')
  await page.getByRole('link', { name: /customer refund policy/i }).first().click()
  await expect(page).toHaveURL(/\/library\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^customer refund policy$/i)
  await page.waitForLoadState('networkidle')
  expect(problems).toEqual([])
})

test('a meeting opens from the meetings list', async ({ page }) => {
  const problems = collectProblems(page)
  await page.goto('/meetings')
  await page.getByRole('link', { name: /vendor onboarding sync/i }).first().click()
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^vendor onboarding sync$/i)
  await page.waitForLoadState('networkidle')
  expect(problems).toEqual([])
})

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  /** With the demo entrance on, a visitor who isn't signed in gets a private copy of the demo (demo-copies.spec.ts) */
  const demoOn = async (page: Page) => {
    await page.goto('/login')
    return page.evaluate(() => !!(window as any).__NUXT__?.config?.public?.demo)
  }

  test('a workspace page sends you to sign in', async ({ page }) => {
    test.skip(await demoOn(page), 'The demo entrance is on, so the page opens in the demo instead')
    const problems = collectProblems(page)
    await page.goto('/decisions')
    await expect(page).toHaveURL(/\/login\?next=(%2F|\/)decisions$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^sign in to sopee$/i)
    expect(problems).toEqual([])
  })

  test('with the demo on, a workspace page opens in the demo', async ({ page }) => {
    test.skip(!(await demoOn(page)), 'The demo entrance is turned off here')
    await page.goto('/decisions')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^decisions$/i)
    await expect(page).toHaveURL(/\/decisions$/)
    await expect(page.getByRole('button', { name: /workspace menu$/ })).toBeVisible()
  })

  test('the sign-up form opens from ?signup=1', async ({ page }) => {
    await page.goto('/login?signup=1')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/create your account/i)
    await expect(page.locator('#name')).toBeVisible()
  })

  test('the demo opens without signing in', async ({ page }) => {
    test.skip(!(await demoOn(page)), 'The demo entrance is turned off here')
    const demo = page.getByRole('button', { name: 'Explore the demo without signing in' })
    await demo.click()
    await expect(page).not.toHaveURL(/\/login/)
    await expect(page.getByRole('button', { name: /workspace menu$/ })).toBeVisible()
  })
})

test('breadcrumbs lead back from a change request', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones show no trail: the page heading stands alone')
  await page.goto('/review/REV-4287')
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(trail.getByRole('link', { name: 'Change requests' })).toHaveAttribute('href', '/review')
  await expect(trail.locator('[aria-current="page"]')).toHaveText('REV-4287')
})

test('approving a change request publishes it, and its sections are indexed for search', async ({ page }, info) => {
  test.skip(!LOCAL, 'It changes data, so it runs only in the local test workspaces')
  await page.goto('/review/REV-4286')
  const review = page.getByRole('region', { name: 'Review', exact: true })
  // The owner isn't on the chain, so it's an Admin override: it needs a reason, and says so on the step it signs
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Admin override' }).click()
  const dialog = page.getByRole('dialog', { name: 'Admin override' })
  const publish = dialog.getByRole('button', { name: 'Override and publish' })
  await expect(publish).toBeDisabled()
  await dialog.getByLabel('Why can’t this wait for the approvers?').fill('Priya is away and finance needs the new threshold this week.')
  await publish.click()
  await expect(dialog).toHaveCount(0)
  // Saved, not only shown: a fresh load still says so
  await page.reload()
  await expect(review.getByText(/Published as version/).first()).toBeVisible()
  await expect(review.getByText(/Admin override by .*: Priya is away/).first()).toBeVisible()

  // The publish queued its sections for the search index and ran them
  const { db } = await import('../../scripts/backend.ts')
  const org = (await db.from('organization').select('id').eq('name', WORKSPACES[info.project.name as Project]).single()).data!.id
  const indexJobs = async () => (await db.from('job').select('status, last_error').eq('org_id', org).eq('kind', 'embed_section')).data ?? []
  await expect.poll(async () => (await indexJobs()).length, { timeout: 60_000 }).toBeGreaterThan(0)
  await expect.poll(async () => (await indexJobs()).every((j) => j.status === 'done' || j.last_error), { timeout: 90_000 }).toBe(true)
  const failed = (await indexJobs()).find((j) => j.status !== 'done')
  test.skip(!!failed && /credential|security token|not authorized|AccessDenied|UnrecognizedClient|region/i.test(failed.last_error ?? ''), `Amazon Bedrock can't be reached from here: ${failed?.last_error}`)
  expect(failed).toBeUndefined()
  expect((await db.rpc('stale_sections', { p_org: org, p_limit: 1 })).data).toEqual([])
})

// Each of these libraries is loaded on demand; these prove the lazy paths still work.
test('edit draft opens the rich-text editor (Tiptap)', async ({ page }) => {
  await page.goto('/review/REV-4287')
  await page.waitForLoadState('networkidle') // clicks before hydration are dropped
  await page.getByRole('button', { name: /edit draft/i }).first().click()
  // The draft's text opens in the document editor, in place of the diff
  await expect(page.getByRole('textbox', { name: 'Document text' })).toBeVisible()
})

test('analytics draws its charts (ECharts)', async ({ page }) => {
  await page.goto('/analytics')
  await expect(page.getByRole('img', { name: /stacked columns/i }).locator('svg, canvas').first()).toBeVisible()
  await expect(page.getByRole('img', { name: /median hours/i }).locator('svg, canvas').first()).toBeVisible()
})
