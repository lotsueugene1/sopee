// Plays a Slack conversation into the demo workspace through the real Slack webhook, signed the way
// Slack signs it, then reads it for decisions through the job runner:
//
//   node scripts/simulate-slack.mjs            reset the simulated channel, post, detect (model calls, a few cents)
//   node scripts/simulate-slack.mjs --no-detect  post only; detection runs when someone has Sopee open
//
// Two threads in #support-ops:
//   1. Michael suggests replacing damaged items instead of refunding, Sarah proposes a Kansas City
//      trial, James (Head of Operations) approves it for every location: one decision, James's, authorized.
//   2. Michael announces that refunds over $200 need a manager: a decision nobody gave him authority
//      for, so it waits for someone to confirm it.
// Plus a channel message that decides nothing.
//
// Needs the local stack, the dev server with SLACK_SIGNING_SECRET in .env, AWS credentials for
// Bedrock, and the seeded demo workspace. Local only: refuses any other stack.
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { createHmac, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

const local = JSON.parse(readFileSync(new URL('../amplify.local.json', import.meta.url), 'utf8')).local
const url = process.env.AMPLIFY_BACKEND_URL ?? local.endpoint
const app = process.env.APP_URL ?? `http://localhost:${local.frontend_port ?? 3000}`
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(app)) throw new Error('Refusing to run against a non-local stack')

const envFile = new URL('../.env', import.meta.url)
const env = existsSync(envFile) ? Object.fromEntries(readFileSync(envFile, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])) : {}
const signingSecret = process.env.SLACK_SIGNING_SECRET ?? env.SLACK_SIGNING_SECRET
if (!signingSecret) throw new Error('No SLACK_SIGNING_SECRET in .env: add one and restart the dev server')

const secret = new URL('../.secrets/demo-login.txt', import.meta.url)
const password = process.env.DEMO_PASSWORD ?? (existsSync(secret) ? readFileSync(secret, 'utf8').match(/password:\s*(\S+)/i)?.[1] ?? readFileSync(secret, 'utf8').trim() : '')
const detect = !process.argv.includes('--no-detect')

const TEAM = 'T0ACMEDEMO'
const CHANNEL = 'C0SUPPORTOPS'
const PEOPLE = {
  michael: { slack: 'U0MICHAEL', email: 'michael.osei@example.com' },
  sarah: { slack: 'U0SARAH', email: 'sarah.kim@example.com' },
  james: { slack: 'U0JAMES', email: 'james.chen@example.com' },
  linda: { slack: 'U0LINDA', email: 'linda.park@example.com' },
}

let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  if (!ok) failures++
}
const must = (res, what) => {
  if (res.error) throw new Error(`${what}: ${JSON.stringify(res.error)}`)
  return res.data
}

const db = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
const org = must(await db.from('organization').select('id, name').eq('name', process.env.SEED_ORG_NAME ?? 'VECINTI').eq('demo_copy', false).single(), 'workspace')
const members = must(await db.from('org_member').select('user_id, display_name, title, email, role').eq('org_id', org.id), 'members')
const byEmail = (e) => members.find((m) => m.email === e)
const owner = members.find((m) => m.role === 'owner')

// ── the workspace has Slack connected and #support-ops switched on ─────────────────────────────
const integ = must(await db.from('integration').upsert({
  org_id: org.id, provider: 'slack', status: 'connected', account_label: `${org.name} (demo Slack)`, external_account_id: TEAM, connected_by: owner.user_id,
}, { onConflict: 'org_id,provider' }).select('id').single(), 'slack integration')
must(await db.from('monitored_channel').upsert({ org_id: org.id, provider: 'slack', external_id: CHANNEL, name: 'support-ops', enabled: true, integration_id: integ.id }, { onConflict: 'org_id,provider,external_id' }), 'channel')
for (const p of Object.values(PEOPLE)) {
  const m = byEmail(p.email)
  if (!m) throw new Error(`demo member ${p.email} is missing: run node scripts/seed-demo.ts`)
  must(await db.from('external_identity').upsert({
    org_id: org.id, provider: 'slack', external_id: p.slack, user_id: m.user_id, display_name: m.display_name, title: m.title ?? '', email: m.email, updated_at: new Date().toISOString(),
  }, { onConflict: 'org_id,provider,external_id' }), 'slack identity')
}

// Earlier runs: start the channel over
const old = must(await db.from('conversation').select('id').eq('org_id', org.id).eq('source', 'slack').like('external_id', `${CHANNEL}:%`), 'old conversations')
if (old.length) {
  const ids = old.map((c) => c.id)
  must(await db.from('job').delete().eq('org_id', org.id).eq('kind', 'detect_decisions').in('status', ['queued', 'running']).in('payload->>conversation_id', ids), 'old jobs')
  // Their change requests go too (their changes are removed with the decisions)
  const oldDecisions = must(await db.from('decision').select('id').in('conversation_id', ids), 'old decisions').map((d) => d.id)
  if (oldDecisions.length) must(await db.from('change_set').delete().in('decision_id', oldDecisions), 'old change requests')
  must(await db.from('decision').delete().in('conversation_id', ids), 'old decisions')
  must(await db.from('conversation').delete().in('id', ids), 'old conversations')
  console.log(`(cleared ${old.length} conversations from an earlier run)`)
}

// ── Slack's side ─────────────────────────────────────────────────────────────────────────────
const sign = (body, ts = Math.floor(Date.now() / 1000)) => ({
  'content-type': 'application/json',
  'x-slack-request-timestamp': String(ts),
  'x-slack-signature': `v0=${createHmac('sha256', signingSecret).update(`v0:${ts}:${body}`).digest('hex')}`,
})
const deliver = async (payload, headers) => {
  const body = JSON.stringify(payload)
  const res = await fetch(`${app}/api/webhooks/slack`, { method: 'POST', headers: headers ?? sign(body), body })
  return { status: res.status, data: await res.json().catch(() => null) }
}
const envelope = (event, eventId = `Ev${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`) => ({
  type: 'event_callback', team_id: TEAM, api_app_id: 'A0SOPEEDEMO', event_id: eventId, event_time: Math.floor(Date.now() / 1000), event,
})

let clock = Date.now() / 1000 - 40 * 60
const nextTs = (minutes) => {
  clock += minutes * 60
  return `${Math.floor(clock)}.${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`
}
const say = async (who, text, thread) => {
  const ts = nextTs(2 + Math.random() * 3)
  const r = await deliver(envelope({ type: 'message', channel: CHANNEL, channel_type: 'channel', user: PEOPLE[who].slack, text, ts, ...(thread ? { thread_ts: thread } : {}) }))
  if (r.status !== 200 || r.data?.stored !== 1) throw new Error(`message not stored: ${r.status} ${JSON.stringify(r.data)}`)
  return ts
}

// The webhook's own checks
const challenge = await deliver({ type: 'url_verification', challenge: 'sopee-check' })
check('answers Slack’s URL verification', challenge.status === 200 && challenge.data?.challenge === 'sopee-check', challenge)
const forged = await deliver(envelope({ type: 'message', channel: CHANNEL, user: PEOPLE.michael.slack, text: 'forged', ts: nextTs(0) }), { 'content-type': 'application/json', 'x-slack-request-timestamp': String(Math.floor(Date.now() / 1000)), 'x-slack-signature': 'v0=00' })
check('refuses an unsigned request', forged.status === 401, forged.status)
const staleBody = JSON.stringify(envelope({ type: 'message', channel: CHANNEL, user: PEOPLE.michael.slack, text: 'replayed', ts: nextTs(0) }))
const stale = await fetch(`${app}/api/webhooks/slack`, { method: 'POST', headers: sign(staleBody, Math.floor(Date.now() / 1000) - 600), body: staleBody })
check('refuses a replayed request older than five minutes', stale.status === 401, stale.status)
const elsewhere = await deliver(envelope({ type: 'message', channel: 'C0NOTWATCHED', user: PEOPLE.michael.slack, text: 'Not a channel Sopee reads', ts: nextTs(0) }))
check('keeps nothing from a channel nobody switched on', elsewhere.status === 200 && elsewhere.data?.stored === 0, elsewhere.data)
const bot = await deliver(envelope({ type: 'message', subtype: 'bot_message', channel: CHANNEL, bot_id: 'B01', text: 'Deploy finished', ts: nextTs(0) }))
check('skips bot messages', bot.status === 200 && bot.data?.stored === 0, bot.data)

// Thread 1: suggestion → proposal → decision
const t1 = await say('michael', 'I think we should start offering a replacement instead of a refund when an item arrives damaged. Most of these customers just want the product, and refunds take 5 days to land.')
await say('sarah', 'Agree. Let’s try it at the Kansas City warehouse next month: damaged-item claims get a free replacement shipped same day, and a refund only if they’d rather have one.', t1)
await say('linda', 'We’d need photos of the damage before shipping the replacement, otherwise this gets abused.', t1)
await say('james', `Approved, with Linda’s photo requirement. Starting January 5 every location offers a same-day replacement for items that arrive damaged before offering a refund. <@${PEOPLE.sarah.slack}> can you get the refund policy and the shipping runbook updated?`, t1)

// Channel noise
await say('linda', 'Does anyone know if the label printer in bay 3 is fixed yet?')

// Thread 2: a decision nobody gave Michael authority for
const t2 = await say('michael', 'Heads up everyone: from Monday, any refund over $200 needs a manager to sign off before Support processes it.')
const dupe = envelope({ type: 'message', channel: CHANNEL, user: PEOPLE.sarah.slack, text: 'Got it, I’ll tell the team.', ts: nextTs(2), thread_ts: t2 })
const first = await deliver(dupe)
const again = await deliver(dupe)
check('stores a redelivered event once', first.data?.stored === 1 && again.data?.duplicate === true, { first: first.data, again: again.data })

// An edit and a delete reach Sopee too
const typo = await say('linda', 'Reminder: the warehouse closes at 4pm on Decmber 24.')
const edit = await deliver(envelope({ type: 'message', subtype: 'message_changed', channel: CHANNEL, ts: nextTs(0), message: { type: 'message', user: PEOPLE.linda.slack, text: 'Reminder: the warehouse closes at 4pm on December 24.', ts: typo } }))
check('applies an edit', edit.data?.updated === 1, edit.data)
const gone = await deliver(envelope({ type: 'message', subtype: 'message_deleted', channel: CHANNEL, ts: nextTs(0), deleted_ts: typo }))
check('deletes a message deleted in Slack', gone.data?.deleted === 1, gone.data)

const convs = must(await db.from('conversation').select('id, external_id, title').eq('org_id', org.id).eq('source', 'slack').like('external_id', `${CHANNEL}:%`), 'conversations')
const thread1 = convs.find((c) => c.external_id === `${CHANNEL}:t:${t1}`)
const thread2 = convs.find((c) => c.external_id === `${CHANNEL}:t:${t2}`)
check('a thread is its own conversation, with the message that started it', !!thread1 && !!thread2)
const t1Lines = must(await db.from('message').select('author_name, author_user_id, body').eq('conversation_id', thread1.id).order('sent_at'), 'thread 1')
check('thread 1 has its first message and three replies', t1Lines.length === 4, t1Lines.length)
check('authors are matched to members by their Slack email', t1Lines.every((l) => !!l.author_user_id), t1Lines.map((l) => l.author_name))
check('mentions read as names', t1Lines.at(-1)?.body.includes('@Sarah Kim'), t1Lines.at(-1)?.body)
console.log(`posted ${convs.length} conversations; detection queued`)

if (!detect) process.exit(failures ? 1 : 0)

// ── read them for decisions, as the app does while someone has it open ──────────────────────
if (!password) throw new Error('No demo password: run node scripts/seed-demo.ts first, or set DEMO_PASSWORD')
const client = createClient(url, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? 'hpk_v1.local')
const signIn = await client.auth.signIn.email({ email: (process.env.DEMO_EMAIL ?? (existsSync(secret) ? readFileSync(secret, 'utf8').match(/email:\s*(\S+)/i)?.[1] : undefined) ?? 'lotsueugene@gmail.com'), password })
if (signIn.error) throw new Error(`sign-in failed: ${signIn.error.code ?? signIn.error.message}`)
const token = (await client.auth.getSession()).data?.session?.access_token
for (let round = 0, now = true; round < 6; round++, now = false) {
  const res = await fetch(`${app}/api/jobs/run`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ orgId: org.id, now }) })
  const r = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`jobs run ${res.status} ${r?.statusMessage ?? ''}`)
  console.log(`jobs: ${r.done} done, ${r.retrying} retrying, ${r.failed} failed, ${r.remaining} left (${Math.round(r.ms / 1000)}s)`)
  if (!r.remaining) break
}

const found = must(await db.from('decision')
  .select('ref, kind, summary, detail, decided_by_name, decided_by_title, authority, authority_reason, impacted_teams, change_type, effective_on, scope_note, conversation_id, decision_evidence(role, message:message_id(author_name))')
  .eq('org_id', org.id).in('conversation_id', convs.map((c) => c.id)).order('ref'), 'decisions')
for (const d of found) {
  console.log(`\n${d.ref}  ${d.kind}  ${d.summary}`)
  console.log(`   by ${d.decided_by_name}${d.decided_by_title ? ` (${d.decided_by_title})` : ''} · ${d.change_type} · teams ${d.impacted_teams.join(', ') || '—'}${d.effective_on ? ` · from ${d.effective_on}` : ''}${d.scope_note ? ` · ${d.scope_note}` : ''}`)
  console.log(`   authority: ${d.authority}. ${d.authority_reason}`)
  console.log(`   evidence: ${d.decision_evidence.map((e) => `${e.message?.author_name} ${e.role}`).join(', ')}`)
}
const fromThread = (c) => found.filter((d) => d.conversation_id === c.id && d.kind === 'decision')
const replacement = [...fromThread(thread1), ...found].find((d) => /replace/i.test(d.summary) && d.kind === 'decision')
check('thread 1: the replacement decision is found as a decision', !!replacement, found.map((d) => d.summary))
check('thread 1: credited to James, who settled it, not Michael who raised it', replacement?.decided_by_name === 'James Chen', replacement?.decided_by_name)
check('thread 1: its evidence shows the suggestion, proposal and decision', ['suggested', 'proposed', 'decided'].every((r) => replacement?.decision_evidence.some((e) => e.role === r)), replacement?.decision_evidence)
check('thread 1: effective January 5', replacement?.effective_on?.endsWith('-01-05'), replacement?.effective_on)
const threshold = found.find((d) => /\$?200/.test(d.summary) && d.kind === 'decision')
check('thread 2: the $200 sign-off rule is found', !!threshold, found.map((d) => d.summary))
check('thread 2: credited to Michael', threshold?.decided_by_name === 'Michael Osei', threshold?.decided_by_name)
check('thread 2: Michael has no authority for it, so it needs confirming', threshold?.authority === 'unauthorized', threshold?.authority)
check('the label printer question is not a decision', !found.some((d) => /printer/i.test(d.summary)))
// Authority is the rules' call: Claude's wording never second-guesses it or talks to Sopee
const secondGuessed = found.filter((d) => /\b(authority|authori[sz]ed|superior|Sopee)\b/i.test(`${d.summary} ${d.detail} ${d.scope_note}`))
check('no finding comments on authority or sign-off (the rules decide that)', !secondGuessed.length, secondGuessed.map((d) => `${d.ref}: ${d.detail}`))

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
