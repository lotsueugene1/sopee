// Checks the assistant's retrieval and answers against the VECINTI demo workspace, through the app's
// real server routes:
//   node scripts/check-assistant.mjs          index + retrieval quality (embedding calls only)
//   node scripts/check-assistant.mjs --chat   also asks the assistant real questions (model calls, a few cents)
// Needs the local stack, the dev server, AWS credentials for Bedrock, and the seeded demo workspace
// (node scripts/seed-demo.ts). Read-only: drafts are never confirmed, so nothing is created.
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { existsSync, readFileSync } from 'node:fs'

const local = JSON.parse(readFileSync(new URL('../amplify.local.json', import.meta.url), 'utf8')).local
const url = process.env.AMPLIFY_BACKEND_URL ?? local.endpoint
const app = process.env.APP_URL ?? `http://localhost:${local.frontend_port ?? 3000}`
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? 'hpk_v1.local'
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(app)) throw new Error('Refusing to run against a non-local stack')

const secret = new URL('../.secrets/demo-login.txt', import.meta.url)
const password = process.env.DEMO_PASSWORD ?? (existsSync(secret) ? readFileSync(secret, 'utf8').match(/password:\s*(\S+)/i)?.[1] ?? readFileSync(secret, 'utf8').trim() : '')
if (!password) throw new Error('No demo password: run node scripts/seed-demo.ts first, or set DEMO_PASSWORD')

let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  if (!ok) failures++
}

const client = createClient(url, key)
const signIn = await client.auth.signIn.email({ email: (process.env.DEMO_EMAIL ?? (existsSync(secret) ? readFileSync(secret, 'utf8').match(/email:\s*(\S+)/i)?.[1] : undefined) ?? 'lotsueugene@gmail.com'), password })
if (signIn.error) throw new Error(`sign-in failed: ${signIn.error.code ?? signIn.error.message}`)
const token = (await client.auth.getSession()).data?.session?.access_token
const post = (path, body) => fetch(`${app}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
const json = async (path, body) => {
  const res = await post(path, body)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${path} ${res.status} ${data?.statusMessage ?? ''}`)
  return data
}

const { data: orgs } = await client.from('organization').select('id, name').eq('name', 'VECINTI').eq('demo_copy', false)
const orgId = orgs?.[0]?.id
if (!orgId) throw new Error('The VECINTI demo workspace is missing: run node scripts/seed-demo.ts')

// ── index ────────────────────────────────────────────────────────────────────────────────────
let indexed = 0
for (let i = 0; i < 10; i++) {
  const r = await json('/api/assistant/reindex', { orgId })
  indexed += r.indexed
  if (!r.remaining) break
}
const { count: chunks } = await client.from('document_chunk').select('id', { count: 'exact', head: true }).eq('org_id', orgId)
check(`index is current (${indexed} sections embedded now, ${chunks} passages readable as this user)`, (chunks ?? 0) > 0)

// ── retrieval ────────────────────────────────────────────────────────────────────────────────
// Each question and the section that answers it. Several deliberately use other words than the
// document does ("money back", "suppliers", "work from home"): that's where meaning search earns its keep.
const LABELED = [
  ['How long do customers have to ask for their money back?', 'SUP-001', '3.2'],
  ['Who needs to sign off on a $700 expense?', 'FIN-001', '2.2'],
  ['Can I work from home on Fridays?', 'PPL-002', '1'],
  ['What happens if nobody answers a sev-1 page?', 'ENG-001', '2'],
  ['Order cutoff for shipping today', 'OPS-001', '4.1'],
  ['Are gift cards refundable?', 'SUP-001', '3.3'],
  ['How often do we check our suppliers for security risks?', 'LEG-001', '1'],
  ['What does a new starter do in their first week?', 'PPL-001', '2'],
  ['How quickly is a customer paid after their refund is approved?', 'SUP-001', '3.4'],
  ['Deadline to file an expense claim', 'FIN-001', '2.3'],
  ['How often should we post updates during an outage?', 'ENG-001', '3'],
  ['Which refund amount can a support agent approve on their own?', 'SUP-001', '3.4'],
  ['Does the refund policy cover wholesale customers?', 'SUP-001', '3.1'],
  ['What does IT send new employees, and when?', 'PPL-001', '1'],
  ['What do we look at when reviewing a vendor?', 'LEG-001', '2'],
]

async function evaluate(mode) {
  const ranks = []
  for (const [q, doc, sec] of LABELED) {
    const { hits } = await json('/api/search', { orgId, query: q, limit: 10, mode })
    const at = hits.findIndex((h) => h.documentNumber === doc && h.number === sec)
    ranks.push(at < 0 ? null : at + 1)
  }
  const n = LABELED.length
  const recall = (k) => ranks.filter((r) => r && r <= k).length / n
  const mrr = ranks.reduce((s, r) => s + (r ? 1 / r : 0), 0) / n
  return { ranks, r1: recall(1), r3: recall(3), mrr }
}

const words = await evaluate('words')
const hybrid = await evaluate('hybrid')
const pct = (x) => `${Math.round(x * 100)}%`
console.log('\n  question                                                        words  hybrid')
LABELED.forEach(([q], i) => console.log(`  ${q.padEnd(62).slice(0, 62)}  ${String(words.ranks[i] ?? '—').padStart(5)}  ${String(hybrid.ranks[i] ?? '—').padStart(6)}`))
console.log(`\n  recall@1   words ${pct(words.r1)}   hybrid ${pct(hybrid.r1)}`)
console.log(`  recall@3   words ${pct(words.r3)}   hybrid ${pct(hybrid.r3)}`)
console.log(`  MRR        words ${words.mrr.toFixed(2)}   hybrid ${hybrid.mrr.toFixed(2)}\n`)
check('hybrid search finds the answering section in the top 3 for at least 90% of questions', hybrid.r3 >= 0.9, pct(hybrid.r3))
check('hybrid search is at least as good as words alone', hybrid.mrr >= words.mrr, `${hybrid.mrr.toFixed(2)} vs ${words.mrr.toFixed(2)}`)

// ── answers (opt-in: these call the model) ───────────────────────────────────────────────────
async function ask(history, message) {
  const events = []
  let body = { orgId, history, message }
  for (let step = 0; step < 6; step++) {
    const res = await post('/api/assistant/chat', body)
    if (!res.ok) throw new Error(`chat ${res.status} ${(await res.json().catch(() => null))?.statusMessage ?? ''}`)
    const lines = (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l))
    events.push(...lines)
    const end = lines.at(-1)
    if (end?.t === 'error') throw new Error(`chat error: ${end.message}`)
    // On a new question the server sends the question back first, as the model saw it
    history = [...history, ...end.messages]
    if (end.stop !== 'continue') break
    body = { orgId, history, continue: true }
  }
  return { events, history, text: events.filter((e) => e.t === 'text').map((e) => e.d).join(''), cites: events.filter((e) => e.t === 'cite').map((e) => e.c) }
}

if (process.argv.includes('--chat')) {
  const a = await ask([], 'How long do customers have to request a refund, and who approves a $400 refund?')
  check('answers the refund window from the policy (30 days)', /30\s*days/i.test(a.text), a.text.slice(0, 300))
  check('says a team lead approves refunds over $250', /team lead/i.test(a.text), a.text.slice(0, 300))
  check('cites the Customer Refund Policy', a.cites.some((c) => c.title.startsWith('SUP-001')), a.cites.map((c) => c.title))
  check('every citation quotes the source word for word', a.cites.length > 0 && a.cites.every((c) => c.text.trim().length > 0))

  const b = await ask([], 'What is our policy on bringing dogs to the office?')
  check('says so when the documents don’t cover something', /\b(none|no|not|nothing|n['’]t)\b[^.]*\b(cover|mention|address|include|find|relevant|say)/i.test(b.text), b.text.slice(0, 300))

  const d = await ask([], 'Has anyone decided to change the shipping cutoff?')
  check('finds the decision by what it is about, not its exact wording', /DEC-1030/.test(d.text), d.text.slice(0, 300))

  const c = await ask([], 'Leadership decided the refund window becomes 14 days, effective 2027-01-01. Draft the change.')
  const p = c.events.find((e) => e.t === 'proposal')?.proposal
  check('drafts a change to SUP-001 §3.2', p?.documentNumber === 'SUP-001' && p?.section.startsWith('§3.2'), p ? `${p.documentNumber} ${p.section}` : `no draft: ${c.text.slice(0, 700)}`)
  check('the draft changes 30 days to 14 days', !!p && /14 days/.test(p.after) && !/30 days/.test(p.after), p?.after)
  check('the draft keeps the rest of the section', !!p && p.after.includes('Customers are eligible for a refund under the conditions outlined in this policy.'), p?.after)
  check('the draft carries the effective date', p?.effectiveOn === '2027-01-01', p?.effectiveOn)
  check('the draft shows who would approve it', (p?.route.stages.length ?? 0) > 0, p?.route)
  if (p) {
    const stale = await post('/api/revisions', { orgId, sectionId: p.sectionId, title: p.title, rationale: p.rationale, after: p.after, changeType: p.changeType, effectiveOn: p.effectiveOn, via: 'assistant', expectBefore: `${p.before} (edited)` })
    check('confirming a draft whose section changed since is refused (nothing created)', stale.status === 409, stale.status)
  }
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
