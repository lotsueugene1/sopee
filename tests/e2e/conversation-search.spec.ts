import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { dataApi, tokenOf } from './requests.ts'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn, type Account } from './accounts.ts'

test.skip(!LOCAL, 'Builds a workspace of its own in the local backend')
test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project')
test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)
const worlds: string[] = []
test.afterEach(async () => {
  const { db } = await backend()
  if (worlds.length) await db.from('organization').delete().in('id', worlds.splice(0))
})

async function as(browser: Browser, info: TestInfo, who: Account, path: string) {
  const page = await (await browser.newContext({ ...info.project.use, storageState: { cookies: [], origins: [] } })).newPage()
  await signIn(page, who, path)
  return page
}
async function found(page: Page, org: string, query: string) {
  const r = await dataApi(page, await tokenOf(page), 'rpc/search_messages', { method: 'POST', body: { p_org: org, p_query: query, p_embedding: null } })
  expect(r.status, r.body).toBe(200)
  return (JSON.parse(r.body) as { body: string; meeting_id: string | null }[])
}

test('search finds what was said in kept Slack messages and meetings, only for members of the workspace, never once expired, and the index keeps nothing of a deleted message', async ({ browser }, info) => {
  test.setTimeout(180_000)
  const [ada, pia, otto] = await Promise.all(['Ada', 'Pia', 'Otto'].map((n) => newAccount(info, `E2E Said ${n}`)))
  const { db, must } = await backend()
  const org = must(await db.from('organization').insert({ name: `E2E Said ${RUN}`, created_by: ada!.id, meeting_retention_days: 7 }).select('id').single(), 'a workspace') as { id: string }
  worlds.push(org.id)
  const elsewhere = must(await db.from('organization').insert({ name: `E2E Said elsewhere ${RUN}`, created_by: otto!.id }).select('id').single(), 'another workspace') as { id: string }
  worlds.push(elsewhere.id)
  must(await db.from('org_member').insert([
    { org_id: org.id, user_id: ada!.id, role: 'owner', display_name: ada!.name, email: ada!.email },
    { org_id: org.id, user_id: pia!.id, role: 'viewer', display_name: pia!.name, email: pia!.email },
    { org_id: elsewhere.id, user_id: otto!.id, role: 'owner', display_name: otto!.name, email: otto!.email },
  ]), 'their members')
  const now = new Date().toISOString()
  const day = now.slice(0, 10)
  const conversations = must(await db.from('conversation').insert([
    { org_id: org.id, source: 'slack', external_id: `CE2ESAIDO:d:${day}`, channel: '#e2e-floor', title: '#e2e-floor', started_at: now, external_url: 'https://slack.com/app_redirect?team=TE2E&channel=CE2ESAIDO' },
    { org_id: org.id, source: 'transcript', external_id: `upload:e2e-said-${RUN}`, channel: 'Vendor sync', title: 'Vendor sync', started_at: now },
  ]).select('id, source'), 'a conversation in each place') as { id: string; source: string }[]
  const floor = conversations.find((c) => c.source === 'slack')!
  const call = conversations.find((c) => c.source === 'transcript')!
  const meeting = must(await db.from('meeting').insert({ org_id: org.id, conversation_id: call.id, requested_by: pia!.id, platform: 'other', status: 'done', provider: 'upload', title: 'Vendor sync', consent_attested_at: now }).select('id').single(), 'its meeting') as { id: string }
  const said = must(await db.from('message').insert([
    { org_id: org.id, conversation_id: floor.id, author_name: 'Ada', body: 'Returns now take 30 days from delivery', sent_at: now },
    { org_id: org.id, conversation_id: floor.id, author_name: 'Pia', body: 'The clinic opens a second site in May', sent_at: now },
    { org_id: org.id, conversation_id: call.id, author_name: 'Pia', body: 'Vendor invoices are paid within 45 days', sent_at: now },
    // Transcripts are kept for the workspace's 7 days, so this line has gone
    { org_id: org.id, conversation_id: call.id, author_name: 'Ada', body: 'The old warehouse code was 1234', sent_at: new Date(Date.now() - 10 * 86_400_000).toISOString() },
  ]).select('id, body'), 'what was said') as { id: string; body: string }[]

  const member = await as(browser, info, pia!, '/')
  const outsider = await as(browser, info, otto!, '/')
  expect((await found(member, org.id, 'returns delivery')).map((m) => m.body)).toEqual(['Returns now take 30 days from delivery'])
  const invoices = await found(member, org.id, 'vendor invoices')
  expect(invoices.map((m) => m.body)).toEqual(['Vendor invoices are paid within 45 days'])
  expect(invoices[0]!.meeting_id).toBe(meeting.id)
  expect(await found(outsider, org.id, 'returns delivery')).toEqual([])
  expect(await found(outsider, org.id, 'vendor invoices')).toEqual([])
  expect(await found(member, org.id, 'warehouse code')).toEqual([])

  // The index follows the same rules, and a message's entry goes with it
  const clinic = said.find((m) => m.body.startsWith('The clinic'))!
  expect((await db.rpc('stale_messages', { p_org: org.id, p_limit: 10 })).data).toHaveLength(3)
  const md5 = must(await db.rpc('message_source_md5', { author_name: 'Pia', body: clinic.body }), 'its fingerprint') as string
  expect(must(await db.rpc('put_message_embeddings', { p_model: 'e2e', p_rows: [{ message_id: clinic.id, md5, embedding: Array(1024).fill(0.01) }, { message_id: clinic.id, md5: 'stale', embedding: Array(1024).fill(0.01) }] as any }), 'its entry')).toBe(1)
  expect((await db.rpc('stale_messages', { p_org: org.id, p_limit: 10 })).data).toHaveLength(2)
  const entries = async (page: Page) => JSON.parse((await dataApi(page, await tokenOf(page), `message_embedding?select=message_id&org_id=eq.${org.id}`)).body) as unknown[]
  expect(await entries(member)).toHaveLength(1)
  expect(await entries(outsider)).toEqual([])
  must(await db.from('message').delete().eq('id', clinic.id), 'deleted in Slack')
  expect((await db.from('message_embedding').select('message_id').eq('message_id', clinic.id)).data).toEqual([])

  // Typed into search, what was said shows under where it was said, and opens there
  await member.keyboard.press('ControlOrMeta+k')
  const panel = member.getByRole('dialog', { name: 'Search Sopee' })
  await panel.getByRole('combobox', { name: 'Search' }).fill('returns delivery')
  await expect(panel.getByRole('group', { name: 'Slack' }).getByRole('option', { name: 'Ada: Returns now take 30 days from delivery' })).toBeVisible()
  await expect(panel.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: /^Slack/ })).toHaveText(/^Slack\s*1$/)
  await panel.getByRole('combobox', { name: 'Search' }).fill('vendor invoices')
  await panel.getByRole('group', { name: 'Meetings' }).getByRole('option', { name: 'Pia: Vendor invoices are paid within 45 days' }).click()
  await expect(member).toHaveURL(new RegExp(`/meetings/${meeting.id}$`))
})
