// Demo meetings for the demo workspace, added the way people add them in Meetings: transcripts
// saved from a meeting app (two linked to its meeting conversations, one full transcript from this
// morning) and recordings made in the browser (one where nobody could be heard, one too long for
// Sopee to read). Every status and message is one the real upload paths produce.
// seed-demo.ts calls seedMeetings() for a fresh workspace; run this file on its own to add them
// to an existing one without rebuilding it (it refuses if the workspace already has meetings):
//
//   node scripts/seed-demo-meetings.ts          "VECINTI" (or SEED_ORG_NAME), local stack
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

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

  const audit: Record<string, unknown>[] = []
  const event = (action: string, id: string, label: string, at: number, detail: Record<string, unknown>, by: typeof owner | null = owner) => audit.push({
    org_id: orgId, actor_user_id: by?.user_id ?? null, actor_label: by?.display_name ?? 'Sopee', action, target_type: 'meeting', target_id: id, target_label: label, detail, at: iso(at),
  })
  // What the transcript and recording routes log (server/api/meetings/transcript.post.ts, audio.post.ts)
  const added = (id: string, label: string, at: number, lines: number, speakers: number) =>
    event('meeting.transcript_added', id, label, at, { lines, speakers, platform: 'other', consent_confirmed: true })
  const recorded = (id: string, label: string, at: number) =>
    event('meeting.recording_added', id, label, at, { format: 'webm', platform: 'other', consent_confirmed: true })

  // 1–2. The weekly incident reviews whose decisions are already in the workspace: transcripts
  // saved from the meeting app and added after each review
  for (const c of convs.slice(0, 2)) {
    const start = Date.parse(c.started_at)
    const end = start + 34 * MIN
    const at = end + 4 * MIN
    const id = randomUUID()
    must(await db.from('meeting').insert({
      id, org_id: orgId, url: null, platform: 'other', title: c.channel, status: 'done', provider: 'upload',
      requested_by: owner.user_id, consent_attested_at: iso(at), conversation_id: c.id, started_at: iso(start), ended_at: iso(end), created_at: iso(at),
    }).select('id').single(), 'incident review meeting')
    must(await db.from('conversation').update({ external_id: `upload:${id}` }).eq('id', c.id).select('id'), 'incident review conversation')
    const lines = must(await db.from('message').select('author_name').eq('conversation_id', c.id), 'lines') as { author_name: string }[]
    added(id, c.channel, at, lines.length, new Set(lines.map((l) => l.author_name)).size)
    event('meeting.transcribed', id, c.channel, at + MIN, { lines: lines.length }, null)
    n++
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
  const vendorEnd = start + 23 * MIN
  const vendorAt = vendorEnd + 3 * MIN
  const vendor = randomUUID()
  const conv = must(await db.from('conversation').insert({ org_id: orgId, source: 'meeting', channel: title, title, external_id: `upload:${vendor}`, started_at: transcript[0]!.sent_at }).select('id').single(), 'vendor conversation') as { id: string }
  must(await db.from('message').insert(transcript.map((t) => ({ ...t, org_id: orgId, conversation_id: conv.id }))).select('id'), 'vendor transcript')
  must(await db.from('meeting').insert({
    id: vendor, org_id: orgId, url: null, platform: 'other', title, status: 'done', provider: 'upload',
    requested_by: owner.user_id, consent_attested_at: iso(vendorAt), conversation_id: conv.id, started_at: iso(start), ended_at: iso(vendorEnd), created_at: iso(vendorAt),
  }).select('id').single(), 'vendor meeting')
  added(vendor, title, vendorAt, transcript.length, new Set(transcript.map((t) => t.author_name)).size)
  event('meeting.transcribed', vendor, title, vendorAt + MIN, { lines: transcript.length }, null)
  n++

  // 4. A recording longer than Sopee reads from one meeting (server/api/meetings/audio/transcribed.post.ts)
  const pAt = now - 3 * 24 * 60 * MIN
  const pricing = randomUUID()
  const tooLong = 'It’s longer than Sopee reads from one meeting, about two hours of talk. Split it into parts and add each one.'
  must(await db.from('meeting').insert({
    id: pricing, org_id: orgId, url: null, platform: 'other', title: 'Quarterly pricing sync', status: 'failed', provider: 'upload', external_id: `audio/${pricing}.webm`,
    status_detail: tooLong, requested_by: owner.user_id, consent_attested_at: iso(pAt), media_deleted_at: iso(pAt + 25 * MIN), created_at: iso(pAt),
  }).select('id').single(), 'too long recording')
  recorded(pricing, 'Quarterly pricing sync', pAt)
  event('meeting.recording_failed', pricing, 'Quarterly pricing sync', pAt + 25 * MIN, { reason: tooLong }, null)
  n++

  // 5. A recording where nobody could be heard
  const bAt = now - 6 * 24 * 60 * MIN
  const board = randomUUID()
  must(await db.from('meeting').insert({
    id: board, org_id: orgId, url: null, platform: 'other', title: 'Board prep', status: 'done', provider: 'upload', external_id: `audio/${board}.webm`,
    status_detail: 'Nobody could be heard in the recording', requested_by: owner.user_id, consent_attested_at: iso(bAt), media_deleted_at: iso(bAt + 3 * MIN), created_at: iso(bAt),
  }).select('id').single(), 'silent recording')
  recorded(board, 'Board prep', bAt)
  n++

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
  const orgs = must(await db.from('organization').select('id').eq('name', name).eq('demo_copy', false), 'find org') as { id: string }[]
  if (orgs.length !== 1) throw new Error(`Expected one workspace named "${name}", found ${orgs.length}`)
  const existing = must(await db.from('meeting').select('id').eq('org_id', orgs[0]!.id).limit(1), 'existing meetings') as unknown[]
  if (existing.length) {
    console.log(`"${name}" already has meetings; nothing added.`)
  } else {
    await seedMeetings(db, orgs[0]!.id)
    console.log(`added demo meetings to "${name}"`)
  }
}
