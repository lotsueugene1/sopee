// Checks decision authority, confirming decisions, impact analysis and change requests across
// documents in the demo workspace, through the app's real server routes:
//
//   node scripts/simulate-slack.mjs              first: plays the Slack threads these checks use
//   node scripts/check-change-management.mjs     authority + confirm + impact + a change request (model calls, a few cents)
//   node scripts/check-change-management.mjs --publish   also approves the change request, publishing its documents together
//
// Leaves the demo workspace with the demo authority rules saved and, unless --publish, one change
// request across documents waiting for approval (what the demo shows). Local only.
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { existsSync, readFileSync } from 'node:fs'

const local = JSON.parse(readFileSync(new URL('../amplify.local.json', import.meta.url), 'utf8')).local
const url = process.env.AMPLIFY_BACKEND_URL ?? local.endpoint
const app = process.env.APP_URL ?? `http://localhost:${local.frontend_port ?? 3000}`
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(app)) throw new Error('Refusing to run against a non-local stack')
const envFile = new URL('../.env', import.meta.url)
const env = existsSync(envFile) ? Object.fromEntries(readFileSync(envFile, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])) : {}
const secret = new URL('../.secrets/demo-login.txt', import.meta.url)
const password = process.env.DEMO_PASSWORD ?? (existsSync(secret) ? readFileSync(secret, 'utf8').match(/password:\s*(\S+)/i)?.[1] ?? readFileSync(secret, 'utf8').trim() : '')
if (!password) throw new Error('No demo password: run node scripts/seed-demo.ts first, or set DEMO_PASSWORD')
const publish = process.argv.includes('--publish')

let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  if (!ok) failures++
}
const must = (res, what) => {
  if (res.error) throw new Error(`${what}: ${JSON.stringify(res.error)}`)
  return res.data
}

const admin = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
const client = createClient(url, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? 'hpk_v1.local')
const signIn = await client.auth.signIn.email({ email: (process.env.DEMO_EMAIL ?? (existsSync(secret) ? readFileSync(secret, 'utf8').match(/email:\s*(\S+)/i)?.[1] : undefined) ?? 'lotsueugene@gmail.com'), password })
if (signIn.error) throw new Error(`sign-in failed: ${signIn.error.code ?? signIn.error.message}`)
const token = (await client.auth.getSession()).data?.session?.access_token
const call = async (path, body, auth = `Bearer ${token}`) => {
  const res = await fetch(`${app}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) }, body: JSON.stringify(body) })
  return { status: res.status, data: await res.json().catch(() => null) }
}

const org = must(await admin.from('organization').select('id').eq('name', 'VECINTI').eq('demo_copy', false).single(), 'workspace')
const members = must(await admin.from('org_member').select('user_id, display_name, email').eq('org_id', org.id), 'members')
const idOf = (first) => members.find((m) => m.display_name.startsWith(first)).user_id
const DECISIONS = 'id, ref, kind, status, authority, authority_reason, confirmed_at, summary'
const find = async (pattern) => (must(await admin.from('decision').select(DECISIONS).eq('org_id', org.id).eq('detected_by', 'sopee').order('detected_at', { ascending: false }), 'decisions')).find((d) => pattern.test(d.summary))
const replacement = await find(/replace/i)
const threshold = await find(/\$?200/)
if (!replacement || !threshold) throw new Error('The simulated Slack decisions are missing: run node scripts/simulate-slack.mjs first')

// ── decision authority ────────────────────────────────────────────────────────────────────
const RULES = [
  { id: 'owners', who: { people: [], titles: [], teams: [], roles: ['owner'] }, scope: { teams: [], changeTypes: [] }, note: 'The workspace owner can decide any change.' },
  { id: 'head-of-ops', who: { people: [idOf('James')], titles: [], teams: [], roles: [] }, scope: { teams: [], changeTypes: [] }, note: 'Head of Operations: decides any change, for any team.' },
  { id: 'operations-manager', who: { people: [idOf('Linda')], titles: [], teams: [], roles: [] }, scope: { teams: ['Operations'], changeTypes: [] }, note: 'Runs day-to-day Operations.' },
  { id: 'support-lead', who: { people: [], titles: ['Support Lead'], teams: [], roles: [] }, scope: { teams: ['Support'], changeTypes: ['procedure', 'contact', 'wording'] }, note: 'Runs the support process; policy changes go to the Head of Operations.' },
  { id: 'finance', who: { people: [idOf('Priya')], titles: [], teams: [], roles: [] }, scope: { teams: ['Finance'], changeTypes: [] } },
  { id: 'legal', who: { people: [idOf('Daniel')], titles: [], teams: [], roles: [] }, scope: { teams: ['Legal'], changeTypes: [] } },
  { id: 'sre', who: { people: [], titles: ['SRE Lead'], teams: [], roles: [] }, scope: { teams: ['Engineering', 'Security'], changeTypes: [] }, note: 'Runs Engineering and Security.' },
  { id: 'admins-wording', who: { people: [], titles: [], teams: [], roles: ['admin'] }, scope: { teams: [], changeTypes: ['wording'] }, note: 'Admins can fix wording anywhere.' },
]
const bad = await call('/api/decisions/authority', { orgId: org.id, rules: [{ id: 'x', who: { people: [], titles: [], teams: [], roles: [] }, scope: { teams: [], changeTypes: [] } }] })
check('refuses a rule that doesn’t say who it’s for', bad.status === 400 && /who it/.test(bad.data?.statusMessage ?? ''), bad)
const saved = await call('/api/decisions/authority', { orgId: org.id, rules: RULES })
check('an owner saves the decision authority rules', saved.status === 200 && saved.data?.ok, saved)
const direct = await client.from('decision_authority').upsert({ org_id: org.id, rules: [] }, { onConflict: 'org_id' })
check('the rules can’t be written from the browser, only through the server', !!direct.error)
const forged = await client.from('decision').update({ authority: 'authorized' }).eq('id', threshold.id).select('id')
check('a decision’s authority can’t be set from the browser', !!forged.error || !forged.data?.length)

const after = must(await admin.from('decision').select(DECISIONS).in('id', [replacement.id, threshold.id]), 'rechecked')
const rep = after.find((d) => d.id === replacement.id)
const thr = after.find((d) => d.id === threshold.id)
check('James is authorized by his own rule now, not just as an admin', rep.authority === 'authorized' && /can decide any change/.test(rep.authority_reason), rep.authority_reason)
check('Michael still needs confirming', thr.authority === 'unauthorized' && !thr.confirmed_at, thr)

// ── confirming ────────────────────────────────────────────────────────────────────────────
const early = await call(`/api/decisions/${threshold.id}/impact`, { orgId: org.id })
check('impact analysis waits until an unauthorized decision is confirmed', early.status === 409, early)
const anySection = must(await admin.from('document_section').select('id, document!inner(org_id, number)').eq('document.org_id', org.id).eq('document.number', 'SUP-001').limit(1).single(), 'a section')
const draftEarly = await call('/api/revisions', { orgId: org.id, sectionId: anySection.id, title: 'Refunds over $200 need a manager', after: 'Refunds over $200 need a manager’s sign-off.', changeType: 'policy', decisionId: threshold.id })
check('a change can’t be drafted from an unconfirmed decision', draftEarly.status === 409 && /needs confirming/.test(draftEarly.data?.statusMessage ?? ''), draftEarly.data?.statusMessage)
const confirmed = await call(`/api/decisions/${threshold.id}/review`, { orgId: org.id, action: 'confirm', note: 'Checked with Finance' })
const thrNow = must(await admin.from('decision').select(DECISIONS).eq('id', threshold.id).single(), 'confirmed')
check('an owner confirms it', confirmed.status === 200 && !!thrNow.confirmed_at, confirmed)
const audit = must(await admin.from('audit_event').select('action, detail').eq('org_id', org.id).eq('target_id', threshold.id).eq('action', 'decision.confirmed'), 'audit')
check('confirming is in the audit log with the note', audit.some((a) => a.detail?.note === 'Checked with Finance'), audit)
// Put it back for the demo: it should show as needing confirmation
must(await admin.from('decision').update({ confirmed_by: null, confirmed_at: null }).eq('id', threshold.id), 'reset confirmation')

// ── the scheduler's way in ────────────────────────────────────────────────────────────────
if (env.CRON_SECRET) {
  const cron = await call('/api/jobs/run', {}, `Bearer ${env.CRON_SECRET}`)
  check('a scheduler with CRON_SECRET runs jobs for every workspace', cron.status === 200 && typeof cron.data?.remaining === 'number', cron)
  const wrong = await call('/api/jobs/run', {}, 'Bearer not-the-secret')
  check('a wrong secret isn’t a scheduler', wrong.status === 401 || wrong.status === 400, wrong.status)
}

// ── impact analysis and a change request across documents ────────────────────────────────
const open = must(await admin.from('change_set').select('ref, status').eq('decision_id', replacement.id), 'existing sets')
if (open.some((s) => s.status === 'open')) {
  console.log(`(${open.find((s) => s.status === 'open').ref} is already open for ${replacement.ref}: skipping impact and drafting)`)
} else {
  let t = Date.now()
  const impact = await call(`/api/decisions/${replacement.id}/impact`, { orgId: org.id })
  console.log(`impact analysis: ${Math.round((Date.now() - t) / 1000)}s, read ${impact.data?.searched} sections`)
  for (const s of impact.data?.sections ?? []) console.log(`   ${s.documentNumber} §${s.number} ${s.heading} (${Math.round(s.confidence * 100)}%): ${s.change}`)
  const docs = new Set((impact.data?.sections ?? []).map((s) => s.documentNumber))
  check('impact analysis finds the refund policy and the shipping runbook', docs.has('SUP-001') && docs.has('OPS-001'), [...docs])
  const stored = must(await admin.from('decision').select('impact, impact_at').eq('id', replacement.id).single(), 'stored impact')
  check('the analysis is kept on the decision', stored.impact?.sections?.length === impact.data?.sections?.length && !!stored.impact_at)

  const picks = (impact.data?.sections ?? []).filter((s) => s.confidence >= 0.5)
  t = Date.now()
  const drafts = await Promise.all(picks.map((s) => call(`/api/decisions/${replacement.id}/draft`, { orgId: org.id, sectionId: s.sectionId, change: s.change })))
  console.log(`drafted ${drafts.length} sections side by side: ${Math.round((Date.now() - t) / 1000)}s`)
  const usable = drafts.map((d) => d.data).filter((d) => d && !d.unchanged && d.after)
  check('each section is drafted with new text', usable.length === picks.length && usable.length >= 2, drafts.map((d) => d.status))
  check('a draft keeps the section’s other text', usable.every((d) => d.after.length > d.before.length * 0.5))

  // A stale item stops the whole request, and nothing is left behind
  const setsBefore = must(await admin.from('change_set').select('id').eq('org_id', org.id), 'sets').length
  const revsBefore = must(await admin.from('revision').select('id').eq('org_id', org.id), 'revisions').length
  const stale = await call('/api/change-sets', {
    orgId: org.id, decisionId: replacement.id, title: 'Damaged items get a same-day replacement', changeType: 'procedure', effectiveOn: '2027-01-05',
    items: [{ sectionId: usable[0].sectionId, after: usable[0].after, expectBefore: usable[0].before }, { sectionId: usable[1].sectionId, after: usable[1].after, expectBefore: 'not what it says' }],
  })
  const setsAfter = must(await admin.from('change_set').select('id').eq('org_id', org.id), 'sets').length
  const revsAfter = must(await admin.from('revision').select('id').eq('org_id', org.id), 'revisions').length
  check('a section that changed since drafting stops the whole request, with nothing created', stale.status === 409 && setsAfter === setsBefore && revsAfter === revsBefore, { status: stale.status, setsBefore, setsAfter, revsBefore, revsAfter })

  const created = await call('/api/change-sets', {
    orgId: org.id, decisionId: replacement.id, title: 'Damaged items get a same-day replacement before a refund', changeType: 'procedure', effectiveOn: '2027-01-05',
    rationale: `From ${replacement.ref}: approved by James Chen in #support-ops.`, teams: ['Operations', 'Support'],
    items: usable.map((d) => ({ sectionId: d.sectionId, after: d.after, expectBefore: d.before })),
  })
  check('creates one change request across the documents', created.status === 200 && /^CR-\d+$/.test(created.data?.ref ?? '') && created.data.revisions.length === usable.length, created)
  const set = must(await admin.from('change_set').select('id, ref, status, effective_on, revision(ref, status, effective_on, document_id, approval(approver_user_id, stage))').eq('ref', created.data.ref).eq('org_id', org.id).single(), 'change set')
  check('each change is routed to its own document’s approvers', set.revision.every((r) => r.approval.length > 0 && r.status === 'pending'), set.revision)
  check('every change takes effect on the decision’s date', set.revision.every((r) => r.effective_on === '2027-01-05'))
  const dec = must(await admin.from('decision').select('status').eq('id', replacement.id).single(), 'decision status')
  check('the decision moves to drafted', dec.status === 'drafted', dec.status)

  if (publish) {
    let last = null
    for (const r of set.revision) {
      const rev = must(await admin.from('revision').select('id').eq('org_id', org.id).eq('ref', r.ref).single(), 'revision')
      const { data, error } = await client.rpc('act_on_revision', { p_revision: rev.id, p_action: 'approve_all', p_note: 'Approved in the change management check' })
      if (error) throw new Error(`approve ${r.ref}: ${error.message}`)
      last = data
      if (r !== set.revision.at(-1)) check(`${r.ref} approved, waiting for the rest`, data === 'approved', data)
    }
    check('the last approval publishes every document together', last === 'published', last)
    const done = must(await admin.from('change_set').select('status, revision(status, published_version)').eq('id', set.id).single(), 'published set')
    check('the change request and all its changes are published', done.status === 'published' && done.revision.every((r) => r.status === 'published' && r.published_version), done)
  }
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
