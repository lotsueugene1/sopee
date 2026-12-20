import { expect, test, type Page } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'
import { choose, picker } from './details.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)
const VIDEO = 'https://www.youtube.com/watch?v=M7lc1UVf-VE'

// The device's voices, standing in: each sentence ends when the test says so
async function fakeVoices(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    const spoken: { text: string; rate: number; voice?: string }[] = []
    let current: { onend?: () => void; onerror?: (e: { error: string }) => void } | null = null
    const voices = [
      { name: 'Test Voice A', lang: 'en-US', voiceURI: 'test-a', default: true, localService: true },
      { name: 'Test Voice B', lang: 'en-GB', voiceURI: 'test-b', default: false, localService: true },
      { name: 'Test Voice C', lang: 'fr-FR', voiceURI: 'test-c', default: false, localService: true },
    ]
    w.__spoken = spoken
    w.__end = () => {
      const u = current
      current = null
      u?.onend?.()
    }
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => voices,
        speak(u: { text: string; rate: number; voice?: { voiceURI: string } }) {
          current = u as typeof current
          spoken.push({ text: u.text, rate: u.rate, voice: u.voice?.voiceURI })
        },
        cancel() {
          const u = current
          current = null
          u?.onerror?.({ error: 'interrupted' })
        },
        addEventListener() {},
        removeEventListener() {},
      },
    })
    w.SpeechSynthesisUtterance = class { text: string; rate = 1; constructor(text: string) { this.text = text } }
  })
}
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: { text: string; rate: number; voice?: string }[] }).__spoken)
const said = async (page: Page) => (await spoken(page)).map((s) => s.text)
const highlighted = (page: Page) => page.evaluate(() => {
  const h = CSS.highlights.get('sopee-listen')
  return h ? [...h].map((r) => r.toString()).join('') : null
})
const endSentence = (page: Page) => page.evaluate(() => (window as unknown as { __end: () => void }).__end())

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

  test('Listen reads a document aloud a sentence at a time with the device’s voices, highlighting each, with pause, previous and next, speed and voice; it skips code, tables and videos', async ({ page }, info) => {
    test.setTimeout(180_000)
    const { db, must } = await backend()
    const owner = await newAccount(info, 'E2E Listen owner')
    const org = must(await db.from('organization').insert({ name: `E2E listen ${RUN}`, created_by: owner.id, time_zone: 'UTC' }).select('id').single(), 'make the workspace') as { id: string }
    try {
      must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'fill the workspace')
      const title = `E2E Forklift ${RUN}`
      const body = 'Look both ways. Sound the horn at corners.\n\n```\nCODE 7\n```\n\n| Speed | Limit |\n|---|---|\n| Yard | 5 |\n\n![](' + VIDEO + ')\n\nPark with the forks down.'
      const doc = must(await db.from('document').insert({ org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title, status: 'published', current_version: 1 }).select('id').single(), 'the document') as { id: string }
      must(await db.from('document_section').insert({ org_id: org.id, document_id: doc.id, ordinal: 0, number: '1', heading: 'Driving', depth: 2, body }), 'its section')
      must(await db.from('document_version').insert({ org_id: org.id, document_id: doc.id, version: 1, markdown: `## 1. Driving\n\n${body}`, label: '1.0', effective_on: '2026-01-15', created_by: owner.id }), 'its version')

      await fakeVoices(page)
      await page.route(/youtube-nocookie\.com/, (r) => r.fulfill({ contentType: 'text/html', body: '<p>Player</p>' }))
      await signIn(page, owner, `/library/${doc.id}`)
      await page.getByRole('button', { name: 'Listen', exact: true }).click()
      const player = page.getByRole('region', { name: 'Listen' })
      await expect(player).toBeVisible()
      await expect.poll(() => said(page)).toEqual([title])
      expect(await highlighted(page)).toBe(title)

      await endSentence(page)
      await expect.poll(() => said(page)).toEqual([title, 'Driving'])
      await endSentence(page)
      await expect.poll(() => highlighted(page)).toBe('Look both ways.')

      // Pause stops it; Play says that sentence again
      await player.getByRole('button', { name: 'Pause' }).click()
      await expect(player.getByRole('button', { name: 'Play' })).toBeVisible()
      await player.getByRole('button', { name: 'Play' }).click()
      await expect.poll(async () => (await said(page)).slice(-2)).toEqual(['Look both ways.', 'Look both ways.'])

      await player.getByRole('button', { name: 'Next sentence' }).click()
      await expect.poll(() => highlighted(page)).toBe('Sound the horn at corners.')
      await player.getByRole('button', { name: 'Previous sentence' }).click()
      await expect.poll(() => highlighted(page)).toBe('Look both ways.')

      // Speed and voice say the sentence again that way, and stay on the device
      await choose(player, 'Speed', '1.5×')
      await expect.poll(async () => (await spoken(page)).at(-1)).toMatchObject({ text: 'Look both ways.', rate: 1.5, voice: 'test-a' })
      await picker(player, 'Voice').click()
      await expect(page.getByRole('option', { name: 'Test Voice C' })).toHaveCount(0)
      await page.getByRole('option', { name: 'Test Voice B' }).click()
      await expect.poll(async () => (await spoken(page)).at(-1)).toMatchObject({ text: 'Look both ways.', rate: 1.5, voice: 'test-b' })
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sopee:listen') ?? '{}'))).toEqual({ rate: 1.5, voice: 'test-b' })

      // Code, the table and the video are skipped
      await endSentence(page)
      await endSentence(page)
      await expect.poll(async () => (await said(page)).at(-1)).toBe('Park with the forks down.')
      expect((await said(page)).join(' ')).not.toMatch(/CODE 7|Yard|Speed|Watch on/)
      await endSentence(page)
      await expect(player.getByRole('button', { name: 'Play' })).toBeVisible()
      expect(await highlighted(page)).toBeNull()

      await player.getByRole('button', { name: 'Close Listen' }).click()
      await expect(player).toBeHidden()
    } finally {
      await db.from('organization').delete().eq('id', org.id)
    }
  })
})
