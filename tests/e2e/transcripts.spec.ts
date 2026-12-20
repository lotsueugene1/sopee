import { expect, test, type Page } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'
import { tokenOf } from './requests.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

const VTT = `WEBVTT

00:00:04.000 --> 00:00:09.000
<v Ana Ruiz>Thirty minutes between incident updates is too long.

00:00:10.000 --> 00:00:16.000
<v Ben Ode>Agreed. From Monday we post updates every 15 minutes.

00:00:17.000 --> 00:00:19.000
<v Ana Ruiz>Done. I’ll update the runbook.
`

/** Reading it for decisions is the AI's work, not this test's: the queued job is checked instead */
const holdBackgroundWork = (page: Page) => page.route('**/api/jobs/run', (r) => r.fulfill({ json: { done: 0, remaining: 0, failed: 0 } }))

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

  async function workspace(info: Parameters<typeof newAccount>[0]) {
    const { db, must } = await backend()
    const owner = await newAccount(info, 'E2E Transcripts owner')
    const org = must(await db.from('organization').insert({ name: `E2E transcripts ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
    must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'make them its owner')
    return { owner, org, db, must }
  }

  test('a transcript saved from a meeting app is kept like a recorded meeting, and queued to be read for decisions', async ({ page }, info) => {
    test.setTimeout(120_000)
    const { owner, org, db } = await workspace(info)
    try {
      await holdBackgroundWork(page)
      await signIn(page, owner, '/meetings')
      await page.getByRole('button', { name: /^add (recording or )?transcript$/i }).first().click()
      const dialog = page.getByRole('dialog', { name: /^add a (recording or )?transcript$/i })
      await dialog.locator('input[type=file]').setInputFiles({ name: 'incident-comms_check-in.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT) })
      await expect(dialog.getByText('3 turns from Ana Ruiz, Ben Ode')).toBeVisible()
      await expect(dialog.getByLabel('Name')).toHaveValue('incident comms check in')
      await expect(dialog.getByRole('button', { name: 'Add transcript' })).toBeDisabled()
      await dialog.getByRole('checkbox').check()
      await dialog.getByRole('button', { name: 'Add transcript' }).click()

      await page.waitForURL(/\/meetings\/[0-9a-f-]{36}$/)
      const meetingId = page.url().split('/').at(-1)!
      await expect(page.getByRole('heading', { level: 1, name: 'incident comms check in' })).toBeVisible()
      await expect(page.getByText(`added by ${owner.name}`)).toBeVisible()
      const transcript = page.getByRole('list', { name: 'Transcript' })
      await expect(transcript.getByRole('listitem')).toHaveCount(3)
      await expect(transcript).toContainText('From Monday we post updates every 15 minutes.')
      await expect(page.getByText('Recording service copy')).toHaveCount(0)

      const { data: meeting } = await db.from('meeting').select('provider, url, status, conversation_id, consent_attested_at').eq('id', meetingId).single()
      expect(meeting).toMatchObject({ provider: 'upload', url: null, status: 'done' })
      expect(meeting!.consent_attested_at).toBeTruthy()
      const { data: conv } = await db.from('conversation').select('source, org_id').eq('id', meeting!.conversation_id!).single()
      expect(conv).toEqual({ source: 'meeting', org_id: org.id })
      const { data: lines } = await db.from('message').select('author_name').eq('conversation_id', meeting!.conversation_id!).order('sent_at')
      expect(lines!.map((l) => l.author_name)).toEqual(['Ana Ruiz', 'Ben Ode', 'Ana Ruiz'])
      const { data: jobs } = await db.from('job').select('status').eq('org_id', org.id).eq('kind', 'detect_decisions').contains('payload', { conversation_id: meeting!.conversation_id })
      expect(jobs).toEqual([{ status: 'queued' }])
      const { data: audit } = await db.from('audit_event').select('detail').eq('org_id', org.id).eq('action', 'meeting.transcript_added').single()
      expect(audit!.detail).toMatchObject({ lines: 3, speakers: 2, consent_confirmed: true })

      await page.goto('/meetings')
      await expect(page.getByRole('link', { name: 'incident comms check in' })).toBeVisible()
      await expect(page.getByText('Transcript added')).toBeVisible()
    } finally {
      await db.from('organization').delete().eq('id', org.id)
    }
  })

  test('a transcript that names nobody can’t be added, in the dialog or on the server, and nobody adds more than ten an hour', async ({ page }, info) => {
    test.setTimeout(120_000)
    const { owner, org, db } = await workspace(info)
    try {
      await holdBackgroundWork(page)
      await signIn(page, owner, '/meetings')
      await page.getByRole('button', { name: /^add (recording or )?transcript$/i }).first().click()
      const dialog = page.getByRole('dialog', { name: /^add a (recording or )?transcript$/i })
      await dialog.getByLabel('Transcript').fill('We agreed incident updates go out every 15 minutes.\n\nStarting Monday.')
      await expect(dialog.getByText('Sopee can’t tell who said what yet.', { exact: false })).toBeVisible()
      await dialog.getByRole('checkbox').check()
      await expect(dialog.getByRole('button', { name: 'Add transcript' })).toBeDisabled()

      const refused = await page.request.post('/api/meetings/transcript', {
        headers: { authorization: `Bearer ${await tokenOf(page)}` },
        data: { orgId: org.id, text: 'Just some notes from the meeting.', consent: true },
      })
      expect(refused.status()).toBe(400)
      expect(await refused.text()).toContain('couldn’t tell who said what')
      expect((await db.from('meeting').select('id').eq('org_id', org.id)).data).toEqual([])

      // Each one is read by the model, so one person adds ten an hour at most
      await db.from('meeting').insert(Array.from({ length: 10 }, () => ({
        org_id: org.id, url: null, provider: 'upload', status: 'done', requested_by: owner.id, consent_attested_at: new Date().toISOString(),
      })))
      const tooMany = await page.request.post('/api/meetings/transcript', {
        headers: { authorization: `Bearer ${await tokenOf(page)}` },
        data: { orgId: org.id, text: VTT, consent: true },
      })
      expect(tooMany.status()).toBe(429)
    } finally {
      await db.from('organization').delete().eq('id', org.id)
    }
  })
})
