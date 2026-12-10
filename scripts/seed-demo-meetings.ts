// Demo meetings for the demo workspace: notetaker meetings linked to its meeting conversations,
// one with a full transcript, one stopped from the meeting chat, one that didn't get in.
// seed-demo.ts calls seedMeetings() for a fresh workspace; run this file on its own to add them
// to an existing one without rebuilding it (it refuses if the workspace already has meetings):
//
//   node scripts/seed-demo-meetings.ts          "VECINTI" (or SEED_ORG_NAME), local stack
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { readFileSync } from 'node:fs'

type Db = ReturnType<typeof createClient>

function must<T>(res: { data: T | null; error: unknown }, what: string): T {
  if (res.error) throw new Error(`${what}: ${JSON.stringify(res.error)}`)
  return res.data as T
}
const iso = (t: number) => new Date(t).toISOString()
const MIN = 60_000

export async function seedMeetings(db: Db, orgId: string) {
  const members = must(await db.from('org_member').select('user_id, display_name, role').eq('org_id', orgId), 'members') as { user_id: string; display_name: string; role: string }[]
  const owner = members.find((m) => m.role === 'owner') ?? members[0]!
  const named = (first: string) => members.find((m) => m.display_name.startsWith(first))?.display_name ?? first
  const convs = must(await db.from('conversation').select('id, channel, started_at').eq('org_id', orgId).eq('source', 'meeting').order('started_at', { ascending: false }), 'meeting conversations') as { id: string; channel: string; started_at: string }[]
  const now = Date.now()
  let n = 0
  const ref = () => `demo-${orgId}-${++n}`

  // The workspace has the notetaker switched on
  must(await db.from('integration').upsert({ org_id: orgId, provider: 'notetaker', status: 'connected', account_label: 'Recall.ai', connected_by: owner.user_id, connected_at: iso(now - 30 * 24 * 60 * MIN) }, { onConflict: 'org_id,provider' }).select('id'), 'notetaker integration')

  const audit: Record<string, unknown>[] = []
  const requested = (id: string, label: string, at: number, platform: string, by = owner) => audit.push({
    org_id: orgId, actor_user_id: by.user_id, actor_label: by.display_name, action: 'meeting.requested', target_type: 'meeting', target_id: id, target_label: label, detail: { platform, consent_confirmed: true }, at: iso(at),
  })
  const sopee = (action: string, id: string, label: string, at: number, detail: Record<string, unknown>) => audit.push({
    org_id: orgId, actor_user_id: null, actor_label: 'Sopee', action, target_type: 'meeting', target_id: id, target_label: label, detail, at: iso(at),
  })

  // 1–2. The weekly incident reviews whose decisions are already in the workspace
  for (const c of convs.slice(0, 2)) {
    const start = Date.parse(c.started_at)
    const end = start + 34 * MIN
    const m = must(await db.from('meeting').insert({
      org_id: orgId, url: 'https://vecinti.zoom.us/j/84512345678?pwd=demo', platform: 'zoom', title: c.channel, status: 'done', provider: 'recall', external_id: ref(),
      requested_by: owner.user_id, consent_attested_at: iso(start - 2 * MIN), conversation_id: c.id, started_at: iso(start), ended_at: iso(end),
      media_deleted_at: iso(end + 6 * MIN), created_at: iso(start - 2 * MIN),
    }).select('id').single(), 'incident review meeting') as { id: string }
    const lines = (must(await db.from('message').select('id').eq('conversation_id', c.id), 'lines') as unknown[]).length
    requested(m.id, c.channel, start - 2 * MIN, 'zoom')
    sopee('meeting.transcribed', m.id, c.channel, end + 5 * MIN, { lines })
  }

  // 3. A full transcript from this morning
  const start = now - 3 * 60 * MIN
  const say = (who: string, s: number, body: string) => ({ author_name: who, author_title: '', body, sent_at: iso(start + s * 1000) })
  const transcript = [
    say(named('Linda'), 0, 'Thanks for joining. One topic today: how we take on new vendors, after last month’s surprise with the payroll tool.'),
    say(named('Tom'), 14, 'The short version is that nobody looked at how they store our data until after the contract was signed.'),
    say(named('Daniel'), 38, 'Legal can’t fix that after signature. We need the security questionnaire back before anyone signs.'),
    say(named('Priya'), 61, 'Finance is fine with that as long as small renewals under five thousand don’t need the full questionnaire every year.'),
    say(named('Tom'), 83, 'Agreed. A yearly attestation is enough for renewals. New vendors get the full questionnaire.'),
    say(named('Linda'), 101, 'Then that’s the decision: new vendors complete the security questionnaire before contract signature; renewals under five thousand need only the yearly attestation.'),
    say(named('Linda'), 118, 'Daniel, can you take the procurement SOP change?'),
    say(named('Daniel'), 126, 'Yes. I’ll draft it today and send it through review.'),
    say('Speaker 5', 139, 'I’ll update the vendor intake form once it’s approved.'),
  ]
  const title = 'Vendor onboarding sync'
  const conv = must(await db.from('conversation').insert({ org_id: orgId, source: 'meeting', channel: title, title, external_id: `recall:${ref()}`, started_at: transcript[0]!.sent_at }).select('id').single(), 'vendor conversation') as { id: string }
  must(await db.from('message').insert(transcript.map((t) => ({ ...t, org_id: orgId, conversation_id: conv.id }))).select('id'), 'vendor transcript')
  const vendorEnd = start + 23 * MIN
  const vendor = must(await db.from('meeting').insert({
    org_id: orgId, url: 'https://meet.google.com/qwe-rtyu-iop', platform: 'google_meet', title, status: 'done', provider: 'recall', external_id: `${ref()}`,
    requested_by: owner.user_id, consent_attested_at: iso(start - MIN), conversation_id: conv.id, started_at: iso(start), ended_at: iso(vendorEnd),
    media_deleted_at: iso(vendorEnd + 5 * MIN), created_at: iso(start - MIN),
  }).select('id').single(), 'vendor meeting') as { id: string }
  requested(vendor.id, title, start - MIN, 'google_meet')
  sopee('meeting.transcribed', vendor.id, title, vendorEnd + 4 * MIN, { lines: transcript.length })

  // 4. Someone asked it to stop from the meeting chat
  const pStart = now - 3 * 24 * 60 * MIN
  const pricing = must(await db.from('meeting').insert({
    org_id: orgId, url: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_demo/0', platform: 'teams', title: 'Quarterly pricing sync', status: 'cancelled', provider: 'recall', external_id: ref(),
    status_detail: `Stopped from the meeting chat by ${named('Daniel')}. Nothing was kept.`, requested_by: owner.user_id, consent_attested_at: iso(pStart - MIN),
    started_at: iso(pStart), ended_at: iso(pStart + 3 * MIN), media_deleted_at: iso(pStart + 6 * MIN), created_at: iso(pStart - MIN),
  }).select('id').single(), 'stopped meeting') as { id: string }
  requested(pricing.id, 'Quarterly pricing sync', pStart - MIN, 'teams')
  sopee('meeting.stopped', pricing.id, 'Quarterly pricing sync', pStart + 3 * MIN, { by: named('Daniel') })

  // 5. Nobody let it in
  const bStart = now - 6 * 24 * 60 * MIN
  const board = must(await db.from('meeting').insert({
    org_id: orgId, url: 'https://vecinti.zoom.us/j/89900011122', platform: 'zoom', title: 'Board prep', status: 'failed', provider: 'recall', external_id: ref(),
    status_detail: 'Waiting room timeout', requested_by: owner.user_id, consent_attested_at: iso(bStart), ended_at: iso(bStart + 10 * MIN), created_at: iso(bStart),
  }).select('id').single(), 'failed meeting') as { id: string }
  requested(board.id, 'Board prep', bStart, 'zoom')

  must(await db.from('audit_event').insert(audit).select('id'), 'meeting audit')
  return n
}

// Run on its own: add demo meetings to an existing workspace
if (import.meta.url === `file://${process.argv[1]}`) {
  const root = new URL('../', import.meta.url)
  const url = process.env.AMPLIFY_BACKEND_URL ?? JSON.parse(readFileSync(new URL('amplify.local.json', root), 'utf8')).local.endpoint
  if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) throw new Error(`Refusing to run against a non-local backend: ${url}`)
  const db = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
  const name = process.env.SEED_ORG_NAME?.trim() || 'VECINTI'
  const orgs = must(await db.from('organization').select('id').eq('name', name), 'find org') as { id: string }[]
  if (orgs.length !== 1) throw new Error(`Expected one workspace named "${name}", found ${orgs.length}`)
  const existing = must(await db.from('meeting').select('id').eq('org_id', orgs[0]!.id).limit(1), 'existing meetings') as unknown[]
  if (existing.length) {
    console.log(`"${name}" already has meetings; nothing added.`)
  } else {
    await seedMeetings(db, orgs[0]!.id)
    console.log(`added demo meetings to "${name}"`)
  }
}
