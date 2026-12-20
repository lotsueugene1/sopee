import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { ask, tokenOf } from './requests.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

// The database is asked to remind at moments the test names (send_reminders' p_at); only this
// workspace is asked, so nobody else is reminded.
test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

/** The coming Monday (never today); at() is a UTC moment that many days from it */
const MONDAY = (() => {
  const d = new Date()
  d.setUTCHours(0, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() + (((8 - d.getUTCDay()) % 7) || 7))
  return d.getTime()
})()
const at = (days: number, time = '10:00') => {
  const [h, m] = time.split(':').map(Number)
  return new Date(MONDAY + days * 86_400_000 + (h! * 60 + m!) * 60_000).toISOString()
}
const dayOf = (iso: string) => iso.slice(0, 10)
const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString()

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

test('training is told once when assigned, unless it’s done or theirs; reminded as it comes due and once overdue; its manager reminds who hasn’t finished; a new version shows what changed', async ({ page }, info) => {
  test.setTimeout(240_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Remind owner')
  const approver = await newAccount(info, 'E2E Remind approver')
  const ann = await newAccount(info, 'E2E Remind Ann')
  const ben = await newAccount(info, 'E2E Remind Ben')
  const cara = await newAccount(info, 'E2E Remind Cara')
  const org = must(await db.from('organization').insert({ name: `E2E training reminders ${RUN}`, created_by: owner.id, time_zone: 'UTC' }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email },
      { org_id: org.id, user_id: approver.id, role: 'approver', display_name: approver.name, email: approver.email },
      { org_id: org.id, user_id: ann.id, role: 'viewer', display_name: ann.name, email: ann.email },
      { org_id: org.id, user_id: ben.id, role: 'viewer', display_name: ben.name, email: ben.email },
      { org_id: org.id, user_id: cara.id, role: 'viewer', display_name: cara.name, email: cara.email },
    ]), 'fill the workspace')
    const doc = must(await db.from('document').insert({
      org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title: `E2E Returns ${RUN}`, status: 'published', current_version: 1, requires_acknowledgment: true,
    }).select('id, number').single(), 'the document') as { id: string; number: string }
    must(await db.from('document_section').insert({ org_id: org.id, document_id: doc.id, ordinal: 0, number: '1', heading: 'Returns', depth: 2, body: 'Returns are accepted within 30 days.' }), 'its section')
    must(await db.from('document_version').insert({ org_id: org.id, document_id: doc.id, version: 1, markdown: '## 1. Returns\n\nReturns are accepted within 30 days.', label: '1.0', effective_on: '2026-01-15', created_by: owner.id }), 'its first version')
    must(await db.from('document_acknowledgment').insert({ org_id: org.id, document_id: doc.id, version: 1, user_id: cara.id, signed_name: cara.name }), 'Cara has read it')

    const title = `E2E Returns basics ${RUN}`
    const training = must(await db.from('training').insert({ org_id: org.id, title, status: 'draft', owner_user_id: owner.id, created_by: owner.id, due_days: 6 }).select('id').single(), 'the training') as { id: string }
    must(await db.from('training_step').insert({ org_id: org.id, training_id: training.id, document_id: doc.id, position: 0 }), 'its step')
    must(await db.from('training_audience').insert({ org_id: org.id, training_id: training.id, kind: 'everyone', created_by: owner.id }), 'assigned to everyone')
    must(await db.from('training').update({ status: 'published', published_at: new Date().toISOString() }).eq('id', training.id).select('id').single(), 'publish it')

    // Told once: not Cara, who had read it already, nor its owner, who made it
    const training_ = async () => (must(await db.from('notification').select('user_id, event, title, detail, link, actor_label, created_at')
      .eq('org_id', org.id).eq('kind', 'training'), 'training notifications') as { user_id: string; event: string; title: string; detail: Record<string, unknown>; link: string; actor_label: string; created_at: string }[])
    const enrolled = must(await db.from('training_enrollment').select('user_id, assigned_at').eq('training_id', training.id), 'who it’s assigned to') as { user_id: string; assigned_at: string }[]
    const due = dayOf(addDays(enrolled[0]!.assigned_at, 6))
    const told = await training_()
    expect(told.map((n) => n.user_id).sort()).toEqual([ann.id, ben.id, approver.id].sort())
    for (const n of told) expect(n).toMatchObject({ event: 'assigned', title, link: `/training/${training.id}`, detail: { due } })

    await signIn(page, ann, '/training')
    await page.getByRole('button', { name: /^Notifications, / }).click()
    await expect(page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: new RegExp(`“${title}” is assigned to you`) })).toContainText('Required')
    await page.keyboard.press('Escape')

    // Due within 3 days: told again on a weekday morning, every 3 days, then overdue
    const toldAt = async (moment: string) => {
      must(await db.from('training_enrollment').update({ assigned_at: moment }).eq('training_id', training.id).select('id'), 'assigned then')
      must(await db.from('notification').update({ created_at: moment }).eq('org_id', org.id).eq('kind', 'training').select('id'), 'told then')
    }
    const remind = async (moment: string) => {
      const { error } = await db.rpc('send_reminders', { p_org: org.id, p_at: moment })
      expect(error).toBeNull()
    }
    await toldAt(at(-2))
    await remind(at(2))
    const soon = await training_()
    // Its owner is assigned it too, so they're reminded though never told it was theirs to do
    expect(soon.filter((n) => n.event === 'due').map((n) => n.user_id).sort()).toEqual([owner.id, ann.id, ben.id, approver.id].sort())
    expect(soon.find((n) => n.user_id === ann.id)).toMatchObject({ detail: { due: dayOf(at(4)), done: 0, total: 1, reminder: true } })
    expect(soon.some((n) => n.user_id === cara.id)).toBe(false)
    await remind(at(3))
    expect((await training_()).find((n) => n.user_id === ann.id)!.created_at).toBe(soon.find((n) => n.user_id === ann.id)!.created_at)
    // Optional training isn't reminded
    must(await db.from('training_enrollment').update({ required: false }).eq('training_id', training.id).eq('user_id', ben.id).select('id').single(), 'Ben’s is optional')
    await remind(at(9))
    const late = await training_()
    expect(late.find((n) => n.user_id === ann.id)).toMatchObject({ event: 'overdue', detail: { due: dayOf(at(4)), reminder: true } })
    expect(late.find((n) => n.user_id === ben.id)).toMatchObject({ event: 'due' })

    // Its manager reminds those who haven't finished, with a note
    await page.context().clearCookies()
    await signIn(page, owner, `/training/${training.id}/manage?tab=people`)
    const ownerToken = await tokenOf(page)
    await page.getByRole('region', { name: 'People' }).getByRole('button', { name: 'Remind', exact: true }).click()
    const dialog = page.getByRole('alertdialog', { name: `Remind people about ${title}?` })
    await dialog.getByLabel('Message (optional)').fill('Please finish it by Friday')
    await dialog.getByRole('button', { name: 'Send reminder' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Reminded 3 people' })).toBeVisible()
    const nudged = await training_()
    expect(nudged.filter((n) => n.event === 'nudge').map((n) => n.user_id).sort()).toEqual([ann.id, ben.id, approver.id].sort())
    expect(nudged.find((n) => n.user_id === ann.id)).toMatchObject({ actor_label: owner.name, detail: { note: 'Please finish it by Friday' } })
    const again = await ask(page, `/api/trainings/${training.id}/remind`, ownerToken, { orgId: org.id, userIds: [ann.id] })
    expect(again.status).toBe(200)
    expect(JSON.parse(again.body)).toEqual({ reminded: 0, asked: 1 })
    const audit = must(await db.from('audit_event').select('action, detail').eq('org_id', org.id).eq('action', 'training.reminded'), 'the audit log')
    expect(audit).toEqual([{ action: 'training.reminded', detail: { people: 3, message: true } }])

    // Only whoever manages it reminds
    await page.context().clearCookies()
    await signIn(page, approver, `/training/${training.id}`)
    expect((await ask(page, `/api/trainings/${training.id}/remind`, await tokenOf(page), { orgId: org.id, userIds: [ann.id] })).status).toBe(403)

    // A new version: Cara, who read the last one, sees what changed; Ann, who never read it, doesn't
    must(await db.from('document_version').insert({
      org_id: org.id, document_id: doc.id, version: 2, markdown: '## 1. Returns\n\nReturns are accepted within 14 days.', summary: 'A shorter return window', label: '2.0',
      effective_on: dayOf(new Date().toISOString()), created_by: owner.id,
    }), 'its second version')
    must(await db.from('document_section').update({ body: 'Returns are accepted within 14 days.' }).eq('document_id', doc.id).select('id').single(), 'its section now')
    must(await db.from('document').update({ current_version: 2 }).eq('id', doc.id).select('id').single(), 'publish it')
    // The database names each version for the day it was published
    const labels = Object.fromEntries((must(await db.from('document_version').select('version, label').eq('document_id', doc.id), 'its versions') as { version: number; label: string }[]).map((v) => [v.version, v.label]))
    await page.context().clearCookies()
    await signIn(page, cara, `/training/${training.id}/${doc.number}`)
    await expect(page.getByTestId('training-banner')).toContainText(`Read it to the end, then confirm you’ve read version ${labels[2]}`)
    await page.getByTestId('training-banner').getByRole('button', { name: 'What changed' }).click()
    const changed = page.getByTestId('what-changed')
    await expect(changed).toContainText(`What changed since version ${labels[1]}, which you read. A shorter return window`)
    await expect(changed.getByRole('group', { name: `What changed in ${doc.number}` })).toContainText('14 days')
    await page.goto(`/library/${doc.id}`)
    await expect(page.getByRole('button', { name: 'What changed' })).toBeVisible()

    await page.context().clearCookies()
    await signIn(page, ann, `/library/${doc.id}`)
    await expect(page.getByText('Please read this')).toBeVisible()
    await expect(page.getByRole('button', { name: 'What changed' })).toHaveCount(0)
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
})
