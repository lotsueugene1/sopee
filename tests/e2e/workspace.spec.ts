import { expect, test } from '@playwright/test'
import { WORKSPACES, type Project } from './target.ts'

/** Only opening a workspace makes this read, so failing it fails just that */
const OPENING = '/rest/former_member'

test('a workspace that can’t be loaded says so in place of the page, and opens when tried again', async ({ page }, info) => {
  const name = WORKSPACES[info.project.name as Project]
  let failing = true
  await page.route((url) => url.pathname.endsWith(OPENING), (route) =>
    failing ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Service unavailable"}' }) : route.continue())
  await page.goto('/library')

  // Not an empty library, which would look as if everything in it were gone
  await expect(page.getByRole('heading', { name: `Couldn’t load ${name}` })).toBeVisible()
  await expect(page.getByText('Check your connection, then try again.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toHaveCount(0)
  await expect(page).toHaveTitle(`Couldn’t load ${name} · Sopee`)

  failing = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Couldn’t load / })).toHaveCount(0)
})
