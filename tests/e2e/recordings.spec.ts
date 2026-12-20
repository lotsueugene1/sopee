import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'
import { tokenOf } from './requests.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

test('the transcription callback answers only Sopee’s own workflow', async ({ request, isMobile }) => {
  test.skip(isMobile, 'One server check is enough')
  for (const authorization of [undefined, 'Bearer wrong', `Bearer ${'x'.repeat(64)}`]) {
    const r = await request.post('/api/meetings/audio/transcribed', {
      headers: authorization ? { authorization } : {},
      data: { key: 'audio/7f0c3a52-1e4b-4c8e-9a51-2b7d0e6f4c11.mp3', status: 'done' },
    })
    expect(r.status(), authorization ?? 'no header').toBe(401)
  }
})

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

  test('a recording is offered only where Sopee can transcribe it, and checked before it uploads', async ({ page, request }, info) => {
    test.setTimeout(120_000)
    const { db, must } = await backend()
    const owner = await newAccount(info, 'E2E Recordings owner')
    const org = must(await db.from('organization').insert({ name: `E2E recordings ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
    must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'make them its owner')
    try {
      await signIn(page, owner, '/meetings')
      const headers = { authorization: `Bearer ${await tokenOf(page)}` }
      const { available } = await (await request.get(`/api/meetings/audio?orgId=${org.id}`, { headers })).json() as { available: boolean }
      const recording = { orgId: org.id, fileName: 'ops-sync.m4a', type: 'audio/x-m4a', bytes: 4_200_000, consent: true }

      await page.getByRole('button', { name: available ? 'Add recording or transcript' : 'Add transcript' }).first().click()
      const dialog = page.getByRole('dialog', { name: available ? 'Add a recording or transcript' : 'Add a transcript' })
      await expect(dialog.getByRole('textbox', { name: 'Transcript' })).toBeVisible()
      if (!available) {
        // Not set up here (no recordings bucket): nothing offers it, and the route says so
        await expect(dialog.getByRole('radio', { name: /recording/i })).toHaveCount(0)
        const r = await request.post('/api/meetings/audio', { headers, data: recording })
        expect(r.status()).toBe(503)
        return
      }

      await dialog.getByRole('radio', { name: /recording/i }).check()
      await dialog.locator('input[type=file]').setInputFiles({ name: 'agenda.txt', mimeType: 'text/plain', buffer: Buffer.from('not a recording') })
      await expect(dialog.getByRole('alert')).toContainText('Sopee can transcribe MP3, M4A')
      await expect(dialog.getByRole('button', { name: 'Upload and transcribe' })).toBeDisabled()

      // The server checks for itself
      const tooBig = await request.post('/api/meetings/audio', { headers, data: { ...recording, bytes: 600 * 1024 * 1024 } })
      expect(tooBig.status()).toBe(413)
      const wrongKind = await request.post('/api/meetings/audio', { headers, data: { ...recording, fileName: 'agenda.txt', type: 'text/plain' } })
      expect(wrongKind.status()).toBe(400)
      const noConsent = await request.post('/api/meetings/audio', { headers, data: { ...recording, consent: false } })
      expect(noConsent.status()).toBe(400)

      // A good one gets a form for its own key, and waits for its transcript
      const started = await request.post('/api/meetings/audio', { headers, data: { ...recording, title: 'Ops sync' } })
      expect(started.status()).toBe(200)
      const { id, upload } = await started.json() as { id: string; upload: { url: string; fields: Record<string, string> } }
      expect(upload.fields.key).toBe(`audio/${id}.m4a`)
      expect(upload.fields['Content-Type']).toBe('audio/mp4')
      const { data: meeting } = await db.from('meeting').select('provider, status, status_detail, external_id, consent_attested_at').eq('id', id).single()
      expect(meeting).toMatchObject({ provider: 'upload', status: 'processing', status_detail: 'Uploading the recording', external_id: `audio/${id}.m4a` })
      expect(meeting!.consent_attested_at).toBeTruthy()
      const { data: audit } = await db.from('audit_event').select('detail').eq('org_id', org.id).eq('action', 'meeting.recording_added').single()
      expect(audit!.detail).toMatchObject({ format: 'm4a', bytes: 4_200_000, consent_confirmed: true })

      // It can't be marked uploaded before it arrives; cancelling forgets it
      const early = await request.post(`/api/meetings/${id}/recording`, { headers, data: { orgId: org.id, action: 'uploaded' } })
      expect(early.status()).toBe(409)
      const cancelled = await request.post(`/api/meetings/${id}/recording`, { headers, data: { orgId: org.id, action: 'cancel' } })
      expect(cancelled.status()).toBe(200)
      const { data: gone } = await db.from('meeting').select('id').eq('id', id)
      expect(gone).toEqual([])
    } finally {
      await db.from('organization').delete().eq('id', org.id)
    }
  })
})
