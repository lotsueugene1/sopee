import { expect, test, type Page } from '@playwright/test'

const panelOf = (page: Page) => page.getByRole('dialog', { name: 'Search Sopee' })
const leftEdge = async (page: Page) => (await panelOf(page).boundingBox())?.x
const still = (translate: string) => translate === 'none' || translate === '0px'

async function openSearch(page: Page, isMobile: boolean) {
  await page.getByRole('button', isMobile ? { name: 'Search', exact: true } : { name: 'Search SOPs, decisions and changes' }).click()
  await expect(panelOf(page).getByRole('combobox', { name: 'Search' })).toBeFocused()
}

/** How the panel moves in its first 150ms: each frame's translate and opacity */
const framesAfter = (page: Page, open: () => Promise<void>) => {
  const frames = page.evaluate(() => new Promise<{ translate: string; opacity: number }[]>((resolve) => {
    const start = performance.now()
    const seen: { translate: string; opacity: number }[] = []
    const tick = () => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]')
      if (el) seen.push({ translate: getComputedStyle(el).translate, opacity: Number(getComputedStyle(el).opacity) })
      if (performance.now() - start < 150) requestAnimationFrame(tick)
      else resolve(seen)
    }
    requestAnimationFrame(tick)
  }))
  return open().then(() => frames)
}

test.describe('beside the sidebar', () => {
  test.skip(({ isMobile }) => isMobile, 'On phones the sidebar is a drawer')

  test('search opens beside the sidebar, follows it as it collapses, and leaves it usable', async ({ page }) => {
    await page.goto('/library')
    const opener = page.getByRole('button', { name: 'Search SOPs, decisions and changes' })
    await opener.click()
    const panel = panelOf(page)
    await expect(panel.getByRole('combobox', { name: 'Search' })).toBeFocused()
    await expect.poll(() => leftEdge(page)).toBe(224)
    expect((await panel.boundingBox())!.width).toBe(page.viewportSize()!.width - 224)

    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(opener).toBeFocused()

    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(panel).toBeVisible()
    await expect.poll(() => leftEdge(page)).toBe(56)
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await expect.poll(() => leftEdge(page)).toBe(224)

    await page.locator('[data-sidebar]').getByRole('link', { name: 'Decisions' }).click()
    await expect(page).toHaveURL(/\/decisions$/)
    await expect(panel).toHaveCount(0)
  })

  test('the panel slides in from the right, and fades instead when motion is reduced', async ({ page }) => {
    await page.goto('/library')
    await expect(page.getByRole('button', { name: 'Search SOPs, decisions and changes' })).toBeVisible()
    const sliding = await framesAfter(page, () => page.keyboard.press('ControlOrMeta+k'))
    expect(sliding.some((f) => !still(f.translate))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(panelOf(page)).toHaveCount(0)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    const fading = await framesAfter(page, () => page.keyboard.press('ControlOrMeta+k'))
    expect(fading.length).toBeGreaterThan(0)
    expect(fading.every((f) => still(f.translate))).toBe(true)
    expect(fading.some((f) => f.opacity < 1)).toBe(true)
  })
})

test('typing finds SOPs, decisions and updates with a count for each, a filter shows one kind, and the count is read out', async ({ page, isMobile }) => {
  await page.goto('/library')
  await openSearch(page, isMobile)
  const panel = panelOf(page)
  await expect(panel.getByRole('radiogroup', { name: 'Show' })).toHaveCount(0)
  await panel.getByRole('combobox', { name: 'Search' }).fill('refund')
  const pills = panel.getByRole('radiogroup', { name: 'Show' })
  const decisions = pills.getByRole('radio', { name: /^Decisions/ })
  await expect(decisions).toHaveText(/^Decisions\s*[1-9]\d*$/)
  await expect(panel.getByRole('status')).toHaveText(/^\d+ results?$/)

  await decisions.click()
  await expect(decisions).toHaveAttribute('aria-checked', 'true')
  await expect(panel.getByRole('group', { name: 'Decisions' })).toBeVisible()
  await expect(panel.getByRole('group', { name: 'SOPs' })).toHaveCount(0)
  await expect(panel.getByRole('option', { name: 'Ask “refund”' })).toHaveCount(0)

  await pills.getByRole('radio', { name: 'All' }).click()
  await expect(panel.getByRole('option', { name: 'Ask “refund”' })).toBeVisible()
  await panel.getByRole('combobox', { name: 'Search' }).fill('zzzz-nothing-here')
  await expect(panel.getByRole('status')).toHaveText('No results')
})

test('on a phone search takes the whole screen and closes with its button', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phones only')
  await page.goto('/library')
  await openSearch(page, true)
  const panel = panelOf(page)
  await expect.poll(() => leftEdge(page)).toBe(0)
  expect((await panel.boundingBox())!.width).toBe(page.viewportSize()!.width)
  await panel.getByRole('button', { name: 'Close search' }).click()
  await expect(panel).toHaveCount(0)
})

test('asking from search answers above the results, says what it looked up, and carries on in Sopee Agent', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Runs once, in the desktop project: it saves a conversation')
  const events = [
    { t: 'tool', id: 't1', name: 'search_sops', label: 'Searching SOPs for “refund window”' },
    { t: 'tool_done', id: 't1', ok: true },
    { t: 'block' },
    { t: 'text', d: 'Refunds are paid within 14 days.' },
    { t: 'cite', c: { source: '/library', title: 'E2E Refunds — §1 Window', text: 'within 14 days' } },
    { t: 'done', messages: [{ role: 'user', content: 'refund window' }, { role: 'assistant', content: 'Refunds are paid within 14 days.' }], stop: null },
  ]
  let answerNow = () => {}
  const held = new Promise<void>((resolve) => (answerNow = resolve))
  await page.route((url) => url.pathname === '/api/assistant/chat', async (route) => {
    await held
    await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${events.map((e) => JSON.stringify(e)).join('\n')}\n` })
  })
  await page.route((url) => url.pathname === '/api/assistant/suggest', (route) => route.fulfill({ json: { followUps: [] } }))
  let saved: string | null = null
  try {
    await page.goto('/library')
    await openSearch(page, false)
    const panel = panelOf(page)
    await panel.getByRole('combobox', { name: 'Search' }).fill('refund window')
    await panel.getByRole('option', { name: 'Ask “refund window”' }).click()
    await expect(panel.getByRole('status')).toHaveText('Searching Sopee')
    const tray = panel.getByRole('region', { name: 'refund window' })
    await expect(tray).toHaveAttribute('aria-busy', 'true')
    await expect(tray).toContainText('Thinking…')
    answerNow()

    await expect(tray).toContainText('Refunds are paid within 14 days.')
    await expect(tray.getByRole('list', { name: 'Sources' })).toContainText('E2E Refunds · §1 Window')
    await tray.getByRole('button', { name: /^1 lookup/ }).click()
    await expect(tray.getByRole('list', { name: 'What Sopee Agent looked up' })).toContainText('Searching SOPs for “refund window”')
    await expect(panel.getByRole('status')).toHaveText('Answer ready, 1 source')
    await expect(tray).not.toHaveAttribute('aria-busy')
    await expect(page).toHaveURL(/\/library$/)

    const open = tray.getByRole('link', { name: 'Open in Sopee Agent' })
    saved = (await open.getAttribute('href'))!.split('/').pop()!
    await open.click()
    await expect(page).toHaveURL(new RegExp(`/agent/${saved}$`))
    await expect(panel).toHaveCount(0)
    await expect(page.getByRole('main').getByText('Refunds are paid within 14 days.')).toBeVisible()
  } finally {
    if (saved) {
      const { db } = await import('../../scripts/backend.ts')
      await db.from('assistant_conversation').delete().eq('id', saved)
    }
  }
})
