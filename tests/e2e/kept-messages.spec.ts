import { createHmac } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { LOCAL, localSetting } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

test.afterEach(removeOwnAccounts)
test.skip(!LOCAL, 'Makes its own workspaces in the local database')
test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project')
test.use({ storageState: { cookies: [], origins: [] } })

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString()

/** A workspace connected to a Slack team, with one conversation of two messages and a decision found in it */
async function slackWorkspace(owner: { id: string; name: string; email: string }, team: string) {
  const { db, must } = await backend()
  const org = must(await db.from('organization').insert({ name: `E2E kept messages ${team}`, created_by: owner.id }).select('id').single(), 'a workspace') as { id: string }
  must(await db.from('org_member').insert({ org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email }), 'its owner')
  must(await db.from('integration').insert({ org_id: org.id, provider: 'slack', status: 'connected', account_label: 'E2E Slack', external_account_id: team, connected_by: owner.id }), 'Slack, connected')
  const convo = must(await db.from('conversation').insert({ org_id: org.id, source: 'slack', channel: '#e2e-refunds', started_at: ago(600) }).select('id').single(), 'a conversation') as { id: string }
  const said = must(await db.from('message').insert([
    { org_id: org.id, conversation_id: convo.id, author_name: 'E2E Person', body: 'Refunds within 14 days from now on', sent_at: ago(500), external_id: `${team}-1` },
    { org_id: org.id, conversation_id: convo.id, author_name: 'E2E Lead', body: 'Agreed', sent_at: ago(400), external_id: `${team}-2` },
  ]).select('id'), 'its messages') as { id: string }[]
  const decision = must(await db.from('decision').insert({
    org_id: org.id, ref: 'DEC-1', conversation_id: convo.id, summary: `E2E refunds in 14 days ${RUN}`, confidence: 0.9, status: 'detected',
    kind: 'decision', impacted_teams: [], decided_by_name: 'E2E Lead', decided_message_id: said[1]!.id, authority: 'authorized',
  }).select('id').single(), 'a decision') as { id: string }
  must(await db.from('decision_evidence').insert(said.map((m, i) => ({ decision_id: decision.id, message_id: m.id, org_id: org.id, role: i ? 'decided' : 'proposed' }))), 'its evidence')
  return { org: org.id, convo: convo.id, decision: decision.id }
}

async function kept(w: { org: string; convo: string; decision: string }) {
  const { db, must } = await backend()
  const { count } = await db.from('message').select('id', { count: 'exact', head: true }).eq('conversation_id', w.convo)
  const convo = must(await db.from('conversation').select('content_deleted_at, content_deleted_note').eq('id', w.convo).single(), 'the conversation') as { content_deleted_at: string | null; content_deleted_note: string | null }
  const decision = must(await db.from('decision').select('id, summary, decided_message_id').eq('id', w.decision).maybeSingle(), 'the decision')
  const audit = must(await db.from('audit_event').select('actor_label, target_label, detail').eq('org_id', w.org).eq('action', 'messages.deleted'), 'the audit log')
  return { messages: count, convo, decision, audit }
}

test('disconnecting Slack deletes the messages kept from it, and the decisions found in them stay', async ({ page }, info) => {
  const { db } = await backend()
  const owner = await newAccount(info, 'E2E Kept messages owner')
  const w = await slackWorkspace(owner, `T_E2E_DISC_${RUN}`)
  try {
    expect((await kept(w)).messages).toBe(2)
    await signIn(page, owner, '/')
    await page.evaluate((id) => localStorage.setItem('sopee:org', id), w.org)
    await page.goto('/integrations/slack')
    await page.getByRole('button', { name: 'Disconnect' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Disconnect Slack?' })
    await expect(confirm).toContainText('deletes the messages it kept from them. Decisions it already found stay.')
    await confirm.getByRole('button', { name: 'Disconnect' }).click()
    await expect(confirm).toBeHidden()

    await expect.poll(async () => (await kept(w)).messages).toBe(0)
    const after = await kept(w)
    expect(after.convo).toEqual({ content_deleted_at: expect.any(String), content_deleted_note: 'Deleted when Slack was disconnected' })
    expect(after.decision).toEqual({ id: w.decision, summary: `E2E refunds in 14 days ${RUN}`, decided_message_id: null })
    expect(after.audit).toEqual([{ actor_label: 'Sopee', target_label: 'Slack', detail: { messages: 2, conversations: 1, reason: 'disconnected' } }])

    await page.goto('/audit')
    await expect(page.getByText('2 messages, after it was disconnected')).toBeVisible()
  } finally {
    await db.from('organization').delete().eq('id', w.org)
  }
})

test('removing Sopee from Slack deletes the messages kept from that Slack team', async ({ request }, info) => {
  const secret = localSetting('SLACK_SIGNING_SECRET')
  test.skip(!secret, 'Signs as Slack with SLACK_SIGNING_SECRET from .env, which the local app reads')
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Kept messages owner')
  const team = `T_E2E_GONE_${RUN}`
  const w = await slackWorkspace(owner, team)
  const other = await slackWorkspace(owner, `T_E2E_STAY_${RUN}`)
  try {
    const body = JSON.stringify({ type: 'event_callback', event_id: `Ev_E2E_${RUN}_uninstalled`, team_id: team, event: { type: 'app_uninstalled' } })
    const at = Math.floor(Date.now() / 1000)
    const signature = `v0=${createHmac('sha256', secret).update(`v0:${at}:${body}`).digest('hex')}`
    const res = await request.post('/api/webhooks/slack', { data: body, headers: { 'content-type': 'application/json', 'x-slack-request-timestamp': String(at), 'x-slack-signature': signature } })
    expect(res.status()).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, deleted: 2, ignored: 'uninstalled' })

    const after = await kept(w)
    expect(after.messages).toBe(0)
    expect(after.convo.content_deleted_note).toBe('Deleted when Sopee was removed from Slack')
    expect(after.decision).toMatchObject({ id: w.decision })
    expect(after.audit).toEqual([{ actor_label: 'Sopee', target_label: 'Slack', detail: { messages: 2, conversations: 1, reason: 'removed' } }])
    expect(must(await db.from('integration').select('status').eq('org_id', w.org).single(), 'its Slack')).toEqual({ status: 'reconnect' })

    expect((await kept(other)).messages).toBe(2)
    expect((await kept(other)).convo.content_deleted_at).toBeNull()
  } finally {
    await db.from('organization').delete().in('id', [w.org, other.org])
    await db.from('webhook_event').delete().eq('event_id', `Ev_E2E_${RUN}_uninstalled`)
  }
})
