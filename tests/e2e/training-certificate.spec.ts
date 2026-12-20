import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { ask, tokenOf } from './requests.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

test('a training that awards a certificate gives one to each person who finishes it from then on, kept as issued; they and its managers download it; anyone checks it by its number only if the training lets them; turned off, nobody new gets one and those issued stay', async ({ page }, info) => {
  test.setTimeout(240_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Certificate owner')
  const vic = await newAccount(info, 'E2E Certificate Vic')
  const wes = await newAccount(info, 'E2E Certificate Wes')
  const uma = await newAccount(info, 'E2E Certificate Uma')
  const org = must(await db.from('organization').insert({ name: `E2E training certificate ${RUN}`, created_by: owner.id, time_zone: 'UTC' }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email },
      { org_id: org.id, user_id: vic.id, role: 'viewer', display_name: vic.name, email: vic.email },
      { org_id: org.id, user_id: wes.id, role: 'viewer', display_name: wes.name, email: wes.email },
      { org_id: org.id, user_id: uma.id, role: 'viewer', display_name: uma.name, email: uma.email },
    ]), 'fill the workspace')
    const doc = must(await db.from('document').insert({
      org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title: `E2E Forklift ${RUN}`, status: 'published', current_version: 1, requires_acknowledgment: true,
    }).select('id, number').single(), 'the document') as { id: string; number: string }
    must(await db.from('document_section').insert({ org_id: org.id, document_id: doc.id, ordinal: 0, number: '1', heading: 'Forklift', depth: 2, body: 'Look both ways.' }), 'its section')
    must(await db.from('document_version').insert({ org_id: org.id, document_id: doc.id, version: 1, markdown: '## 1. Forklift\n\nLook both ways.', label: '1.0', effective_on: '2026-01-15', created_by: owner.id }), 'its version')
    const title = `E2E Forklift safety ${RUN}`
    const training = must(await db.from('training').insert({ org_id: org.id, title, status: 'draft', owner_user_id: owner.id, created_by: owner.id }).select('id').single(), 'the training') as { id: string }
    must(await db.from('training_step').insert({ org_id: org.id, training_id: training.id, document_id: doc.id, position: 0 }), 'its step')
    must(await db.from('training_audience').insert(
      [vic, wes, uma].map((p) => ({ org_id: org.id, training_id: training.id, kind: 'person', user_id: p.id, created_by: owner.id })),
    ), 'assigned to Vic, Wes and Uma')
    must(await db.from('training').update({ status: 'published', published_at: new Date().toISOString() }).eq('id', training.id).select('id').single(), 'publish it')
    const read = (p: { id: string; name: string }) => db.from('document_acknowledgment').insert({ org_id: org.id, document_id: doc.id, version: 1, user_id: p.id, signed_name: p.name })
    const certificates = async (userId: string) => must(await db.from('training_certificate').select('id, number, person_name, training_title, org_name').eq('training_id', training.id).eq('user_id', userId), 'certificates') as { id: string; number: string; person_name: string; training_title: string; org_name: string }[]

    // Wes finishes before it awards one, and gets none
    must(await read(wes), 'Wes reads it')
    expect(await certificates(wes.id)).toEqual([])

    // Its owner turns certificates on
    await signIn(page, owner, `/training/${training.id}/manage?tab=settings`)
    await page.getByRole('switch', { name: 'Award a certificate' }).click()
    await expect(page.getByRole('switch', { name: 'Anyone with the number can check it' })).not.toBeChecked()
    await expect.poll(async () => (must(await db.from('training').select('certificate').eq('id', training.id).single(), 'the training') as { certificate: boolean }).certificate).toBe(true)

    // Vic finishes and gets one, kept as it was issued
    await page.context().clearCookies()
    await signIn(page, vic, `/training/${training.id}/${doc.number}`)
    await page.getByTestId('read-confirm').getByRole('button', { name: 'I’ve read it' }).click()
    await expect.poll(async () => (await certificates(vic.id)).length).toBe(1)
    const [mine] = await certificates(vic.id)
    expect(mine!.number).toMatch(/^\d{4}-\d{4}-\d{4}$/)
    expect(mine).toMatchObject({ person_name: vic.name, training_title: title, org_name: `E2E training certificate ${RUN}` })
    must(await db.from('training').update({ title: `${title} renamed` }).eq('id', training.id).select('id'), 'rename it')
    expect((await certificates(vic.id))[0]!.training_title).toBe(title)

    await page.goto(`/training/${training.id}`)
    await expect(page.getByTestId('certificate')).toContainText(mine!.number)
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download certificate' }).click()
    expect((await download).suggestedFilename()).toMatch(/^Certificate .*\.pdf$/)
    const vicToken = await tokenOf(page)
    const pdf = await ask(page, `/api/trainings/certificates/${mine!.id}?orgId=${org.id}`, vicToken)
    expect(pdf.status).toBe(200)
    expect(pdf.body.startsWith('%PDF')).toBe(true)
    await page.goto('/training')
    await page.getByRole('radio', { name: /^Completed/ }).click()
    await expect(page.getByRole('button', { name: `Download the certificate for ${title} renamed` })).toBeVisible()

    // Uma can't download Vic's
    await page.context().clearCookies()
    await signIn(page, uma, '/training')
    expect((await ask(page, `/api/trainings/certificates/${mine!.id}?orgId=${org.id}`, await tokenOf(page))).status).toBe(404)

    // Nobody can check it by its number until the training lets them
    await page.context().clearCookies()
    await page.goto(`/verify/${mine!.number}`)
    await expect(page.getByRole('heading', { name: 'This certificate doesn’t exist' })).toBeVisible()

    // Its owner sees it in Vic's record and lets anyone check
    await signIn(page, owner, `/training/${training.id}/manage?tab=people`)
    await page.getByRole('button', { name: vic.name }).first().click()
    await expect(page.getByTestId('person-panel').getByTestId('certificate')).toContainText(mine!.number)
    const ownerToken = await tokenOf(page)
    expect((await ask(page, `/api/trainings/certificates/${mine!.id}?orgId=${org.id}`, ownerToken)).status).toBe(200)
    await page.keyboard.press('Escape')
    await page.goto(`/training/${training.id}/manage?tab=settings`)
    await page.getByRole('switch', { name: 'Anyone with the number can check it' }).click()
    await expect.poll(async () => (must(await db.from('training').select('certificate_checkable').eq('id', training.id).single(), 'the training') as { certificate_checkable: boolean }).certificate_checkable).toBe(true)

    await page.context().clearCookies()
    await page.goto('/verify')
    await page.getByLabel('Certificate number').fill(mine!.number)
    await page.getByRole('button', { name: 'Check' }).click()
    const checked = page.getByTestId('verify-result')
    await expect(checked).toContainText(vic.name)
    await expect(checked).toContainText(title)
    await expect(checked).toContainText('Completed')
    await expect(checked).not.toContainText(vic.email)

    // Turned off, nobody new gets one, and the one issued stays and can still be checked
    await signIn(page, owner, `/training/${training.id}/manage?tab=settings`)
    await page.getByRole('switch', { name: 'Award a certificate' }).click()
    await expect.poll(async () => (must(await db.from('training').select('certificate').eq('id', training.id).single(), 'the training') as { certificate: boolean }).certificate).toBe(false)
    must(await read(uma), 'Uma reads it')
    expect(await certificates(uma.id)).toEqual([])
    expect(await certificates(vic.id)).toHaveLength(1)
    const audit = (must(await db.from('audit_event').select('action, detail').eq('org_id', org.id).eq('action', 'training.updated'), 'the audit log') as { detail: { changed: string[] } }[]).flatMap((e) => e.detail.changed)
    expect(audit).toEqual(expect.arrayContaining(['certificate']))
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
})
