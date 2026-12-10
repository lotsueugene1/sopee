import { expect, test, type Page } from '@playwright/test'

const ROUTES: Array<[path: string, heading: RegExp]> = [
  ['/', /good (morning|afternoon|evening)/i],
  ['/decisions', /decisions/i],
  ['/review', /review queue/i],
  ['/review/REV-4287', /update refund window/i],
  ['/library', /sop library/i],
  ['/library/d_refund', /refund/i],
  ['/library/upload', /add sop/i],
  ['/analytics', /analytics/i],
  ['/audit', /audit log/i],
  ['/settings', /settings/i],
  ['/settings?tab=workflows', /settings/i],
  ['/login', /sign in to sopee/i],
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

test('breadcrumbs resolve on the server for dynamic pages', async ({ request }) => {
  const html = await (await request.get('/review/REV-4287')).text()
  expect(html).toMatch(/aria-label="Breadcrumb"[\s\S]*Review queue[\s\S]*REV-4287/)
})

test('approving a revision publishes it', async ({ page }) => {
  await page.goto('/review/REV-4287')
  await page.waitForLoadState('networkidle') // clicks before hydration are dropped
  await page.getByRole('button', { name: /approve & publish/i }).first().click()
  await expect(page.getByText(/all approvers signed off/i)).toBeVisible()
})

// Each of these libraries is loaded on demand; these prove the lazy paths still work.
test('edit draft opens the rich-text editor (Tiptap)', async ({ page }) => {
  await page.goto('/review/REV-4287')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /edit draft/i }).first().click()
  await expect(page.getByLabel('Proposed section text')).toBeVisible()
})

test('analytics draws its charts (ECharts)', async ({ page }) => {
  await page.goto('/analytics')
  await expect(page.getByRole('img', { name: /stacked columns/i }).locator('svg').first()).toBeVisible()
  await expect(page.getByRole('img', { name: /median hours/i }).locator('svg').first()).toBeVisible()
})

test('approval workflow builder renders its steps (Vue Flow)', async ({ page }) => {
  await page.goto('/settings?tab=workflows')
  await expect(page.locator('.vue-flow__node')).toHaveCount(4)
})
