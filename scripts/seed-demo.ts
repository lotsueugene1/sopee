// Builds the "VECINTI" demo workspace in the real database: users, members, SOPs with history,
// conversations, sample decisions checked against the demo's decision authority rules with the real
// check, open revisions routed through the real approval rules, meeting transcripts and recordings
// (scripts/seed-demo-meetings.ts), trainings with quizzes and certificates (scripts/seed-demo-trainings.ts),
// and the audit log.
//
//   node scripts/seed-demo.ts            local stack (must be running)
//   node scripts/seed-demo.ts --reset    delete the existing demo workspace first
//   AWS_REGION=<region> AMPLIFY_BACKEND_URL=<url> node scripts/seed-demo.ts --allow-remote
//                                        a deployed environment, with your own AWS credentials
//
// Runs as service_role (bypasses RLS), so it is server-side tooling only. The demo login is
// DEMO_EMAIL (the workspace owner's own address); its password is read from DEMO_PASSWORD or generated once and kept in
// .secrets/demo-login.txt (gitignored).
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fixturesAt } from '../app/fixtures/index.ts'
import { DOCUMENT_OWNER, changeSource, route, validate, type ApprovalPolicy } from '../shared/workflow/index.ts'
import { seedMeetings } from './seed-demo-meetings.ts'
import { seedCertificates, seedQuizzes, seedTrainings } from './seed-demo-trainings.ts'
import { addMonths, suggestCode } from '../shared/library.ts'
import { sectionize } from '../server/services/documents/sectionize.ts'
import { db, ensureUser, must, root } from './backend.ts'
import { checkAuthority, type AuthorityRule } from '../shared/authority.ts'

const RESET = process.argv.includes('--reset')
// SEED_ORG_NAME seeds a second, throwaway workspace (to try a seed change without touching the demo one)
const ORG_NAME = process.env.SEED_ORG_NAME?.trim() || 'VECINTI'
const DOMAIN = 'example.com'
// The demo account is the owner's own; everyone else in the workspace is made up
const DEMO_EMAIL = process.env.DEMO_EMAIL?.trim() || 'lotsueugene@gmail.com'

function demoPassword(): string {
  if (process.env.DEMO_PASSWORD) return process.env.DEMO_PASSWORD
  const file = new URL('.secrets/demo-login.txt', root)
  if (existsSync(file)) return /password: (\S+)/.exec(readFileSync(file, 'utf8'))![1]!
  const password = randomBytes(12).toString('base64url')
  mkdirSync(new URL('.secrets/', root), { recursive: true })
  writeFileSync(file, `Sopee demo login (local only)\nemail: ${DEMO_EMAIL}\npassword: ${password}\n`, { mode: 0o600 })
  return password
}

// ── people ──────────────────────────────────────────────────────────────────────────────────
const fx = fixturesAt(Math.floor(Date.now() / 600_000) * 600_000)
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const PEOPLE: Record<string, { name: string; title: string; team: string; role: 'owner' | 'admin' | 'approver' | 'viewer' }> = {
  me: { name: fx.currentUser.name, title: fx.currentUser.role!, team: 'Operations', role: 'owner' },
  linda: { name: fx.people.linda.name, title: fx.people.linda.role!, team: 'Operations', role: 'admin' },
  james: { name: fx.people.james.name, title: fx.people.james.role!, team: 'Operations', role: 'admin' },
  sarah: { name: fx.people.sarah.name, title: fx.people.sarah.role!, team: 'Support', role: 'approver' },
  michael: { name: fx.people.michael.name, title: fx.people.michael.role!, team: 'Operations', role: 'approver' },
  priya: { name: fx.people.priya.name, title: fx.people.priya.role!, team: 'Finance', role: 'approver' },
  daniel: { name: fx.people.daniel.name, title: fx.people.daniel.role!, team: 'Legal', role: 'approver' },
  aisha: { name: fx.people.aisha.name, title: fx.people.aisha.role!, team: 'People', role: 'approver' },
  tom: { name: fx.people.tom.name, title: fx.people.tom.role!, team: 'Engineering', role: 'approver' },
}
const emailOf = (key: string) => (key === 'me' ? DEMO_EMAIL : `${PEOPLE[key]!.name.toLowerCase().replace(/[^a-z]+/g, '.')}@${DOMAIN}`)
const keyOfPerson = (personId: string) => (personId === 'u_me' ? 'me' : personId.replace(/^u_/, ''))

// ── history the SOPs' current wording came from (each becomes a published revision) ─────────
interface Past {
  section: string
  changeType: 'policy' | 'procedure' | 'contact' | 'wording'
  before: string
  title: string
  rationale: string
  source: 'slack' | 'meeting'
  channel: string
  messages: [string, string][]
  approvers: string[]
  teams: string[]
  daysAgo: number
  decisionRef?: string
}
const HISTORY: Past[] = [
  {
    section: 'd_refund_s3', decisionRef: 'DEC-1021',
    before: 'Support agents approve refunds up to $250. Larger refunds require a team lead.\n\nRefunds are processed within 7 business days of approval.',
    title: 'Process refunds within 5 business days', changeType: 'procedure', rationale: 'Shorten refund processing to 5 business days to match the enterprise SLA commitment.',
    source: 'slack', channel: '#support', teams: ['Support'], daysAgo: 8, approvers: ['linda'],
    messages: [['sarah', 'Enterprise renewals now include an SLA. Can we commit to processing approved refunds within 5 business days instead of 7?'], ['linda', 'Yes, finance confirmed they can turn them around in 5. Let’s make it the standard.']],
  },
  {
    section: 'd_refund_s2',
    before: 'Gift cards and final sale items are not refundable.\n\nDefective items are covered by the warranty policy instead.',
    title: 'Personalised products are not refundable', changeType: 'policy', rationale: 'Personalised items cannot be resold, so they join the non-refundable list.',
    source: 'slack', channel: '#support', teams: ['Support', 'Legal'], daysAgo: 27, approvers: ['linda'],
    messages: [['sarah', 'We keep getting refund requests for engraved items. We can’t resell those.'], ['daniel', 'Legally fine to exclude them as long as it’s stated before purchase. Add personalised products to the exceptions.']],
  },
  {
    section: 'd_expense_s2',
    before: 'Submit expenses within 60 days through the finance portal.',
    title: 'Submit expenses within 30 days', changeType: 'policy', rationale: 'Month-end close needs expenses within 30 days.',
    source: 'slack', channel: '#finance', teams: ['Finance'], daysAgo: 36, approvers: ['priya'],
    messages: [['priya', 'Late expense claims are breaking month-end close. Proposing a 30-day submission window.'], ['james', 'Agreed, 30 days. Please update the policy.']],
  },
  {
    section: 'd_incident_s2',
    before: 'Post updates in #incidents every hour until resolved.',
    title: 'Incident updates every 30 minutes', changeType: 'procedure', rationale: 'Customers asked for more frequent status during outages.',
    source: 'meeting', channel: 'Weekly incident review', teams: ['Engineering', 'Support'], daysAgo: 43, approvers: ['tom'],
    messages: [['tom', 'Support said hourly updates aren’t enough during Sev-1s. Let’s post every 30 minutes.'], ['sarah', 'That would help a lot. Customers keep asking us for status.']],
  },
  {
    section: 'd_remote_s0',
    before: 'All full-time employees may work remotely up to two days a week.',
    title: 'Remote work up to three days a week', changeType: 'policy', rationale: 'Leadership approved a third remote day after the pilot.',
    source: 'slack', channel: '#people-ops', teams: ['People'], daysAgo: 50, approvers: ['aisha', 'james'],
    messages: [['aisha', 'The three-day remote pilot went well: engagement up, no drop in output. Proposing we make it policy.'], ['james', 'Approved from leadership. Three days it is.']],
  },
  {
    section: 'd_onboarding_s1',
    before: 'The new hire meets their onboarding buddy.',
    title: 'Security training in the first week', changeType: 'procedure', rationale: 'Security asked for training before system access is widened.',
    source: 'slack', channel: '#people-ops', teams: ['People', 'Security'], daysAgo: 20, approvers: ['aisha'],
    messages: [['tom', 'New hires are getting broad access before security training. Can training move into week one?'], ['aisha', 'Yes, adding it to the first-week checklist.']],
  },
]

// ── approval rules ────────────────────────────────────────────────────────────────────────
function demoPolicy(u: Record<string, string>, incidentDocId: string): ApprovalPolicy {
  return {
    version: 2,
    rules: [
      { id: 'incident', name: 'Incident runbook', match: 'all', conditions: [{ id: 'c1', field: 'document', values: [incidentDocId] }],
        steps: [{ id: 's1', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }, { id: 's2', label: 'Head of Operations', mode: 'all', approvers: [u.james!] }] },
      { id: 'finance', name: 'Finance changes', match: 'all', conditions: [{ id: 'c2', field: 'team', values: ['Finance'] }],
        steps: [{ id: 's3', label: 'Finance review', mode: 'any', approvers: [u.priya!] }, { id: 's4', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }] },
      { id: 'support', name: 'Customer Support changes', match: 'all', conditions: [{ id: 'c3', field: 'team', values: ['Support'] }],
        steps: [{ id: 's5', label: 'Support lead', mode: 'all', approvers: [u.sarah!] }, { id: 's6', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }] },
    ],
    fallback: [{ id: 'owner', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }],
  }
}

/** Who may decide what in the demo workspace (shared/authority's rule shape). Michael Osei matches none of them. */
function demoAuthority(u: Record<string, string>): AuthorityRule[] {
  return [
    { id: 'owners', who: { people: [], titles: [], teams: [], roles: ['owner'] }, scope: { teams: [], changeTypes: [] }, note: 'The workspace owner can decide any change.' },
    { id: 'head-of-ops', who: { people: [u.james!], titles: [], teams: [], roles: [] }, scope: { teams: [], changeTypes: [] }, note: 'Head of Operations: decides any change, for any team.' },
    { id: 'operations-manager', who: { people: [u.linda!], titles: [], teams: [], roles: [] }, scope: { teams: ['Operations'], changeTypes: [] }, note: 'Runs day-to-day Operations.' },
    { id: 'support-lead', who: { people: [], titles: ['Support Lead'], teams: [], roles: [] }, scope: { teams: ['Support'], changeTypes: ['procedure', 'contact', 'wording'] }, note: 'Runs the support process; policy changes go to the Head of Operations.' },
    { id: 'finance', who: { people: [u.priya!], titles: [], teams: [], roles: [] }, scope: { teams: ['Finance'], changeTypes: [] } },
    { id: 'legal', who: { people: [u.daniel!], titles: [], teams: [], roles: [] }, scope: { teams: ['Legal'], changeTypes: [] } },
    { id: 'sre', who: { people: [], titles: ['SRE Lead'], teams: [], roles: [] }, scope: { teams: ['Engineering', 'Security'], changeTypes: [] }, note: 'Runs Engineering and Security.' },
    { id: 'admins-wording', who: { people: [], titles: [], teams: [], roles: ['admin'] }, scope: { teams: [], changeTypes: ['wording'] }, note: 'Admins can fix wording anywhere.' },
  ]
}

const DECISION_STATUS: Record<string, string> = { pending: 'drafted', detected: 'detected', matched: 'matched', approved: 'approved', rejected: 'rejected' }

async function main() {
  const password = demoPassword()
  const users: Record<string, string> = {}
  for (const key of Object.keys(PEOPLE)) users[key] = await ensureUser(emailOf(key), PEOPLE[key]!.name, key === 'me' ? password : undefined)
  console.log(`users ready: ${Object.keys(users).length}`)

  const existing = must(await db.from('organization').select('id').eq('name', ORG_NAME).eq('created_by', users.me!).eq('demo_copy', false), 'find org') as { id: string }[]
  if (existing.length && !RESET) {
    console.log(`"${ORG_NAME}" already exists. Run with --reset to rebuild it.`)
    return
  }
  for (const o of existing) must(await db.from('organization').delete().eq('id', o.id).select('id'), 'delete org')

  // Version labels are the publish date in the workspace's zone: use the zone of the machine running the demo
  const org = must(await db.from('organization').insert({
    name: ORG_NAME, created_by: users.me!, draft_threshold: 0.7, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }).select('id').single(), 'org') as { id: string }
  const orgId = org.id
  must(await db.from('org_member').insert(Object.entries(PEOPLE).map(([k, p]) => ({
    org_id: orgId, user_id: users[k]!, role: p.role, display_name: p.name, email: emailOf(k), title: p.title, team: p.team,
    joined_at: ago(60 * 24 * (k === 'me' ? 90 : 80)),
  }))), 'members')

  // Departments: one per team the SOPs belong to. Their codes start each document's number (SUP-001).
  const DEPT_CODES: Record<string, string> = { Support: 'SUP', People: 'PPL', Finance: 'FIN', Legal: 'LEG', Engineering: 'ENG', Operations: 'OPS', Security: 'SEC' }
  const deptIds: Record<string, string> = {}
  for (const name of [...new Set([...fx.documents.map((d) => d.tags[0] || 'Operations'), 'Operations'])]) {
    const row = must(await db.from('department').insert({ org_id: orgId, name, code: DEPT_CODES[name] ?? suggestCode(name), created_by: users.me! }).select('id').single(), `department ${name}`) as { id: string }
    deptIds[name] = row.id
  }
  const nameOf = Object.fromEntries(Object.entries(users).map(([k, id]) => [id, PEOPLE[k]?.name ?? k]))

  // SOPs: hosted in Sopee (connect Notion, Google Docs or Confluence to import linked ones)
  const docIds: Record<string, string> = {}
  const sectionIds: Record<string, string> = {}
  const sectionBody: Record<string, string> = {}
  const sectionDoc: Record<string, string> = {}
  for (const d of fx.documents) {
    const created = must(await db.from('document').insert({
      org_id: orgId, title: d.title, department_id: deptIds[d.tags[0] || 'Operations']!, platform: 'sopee', sync_mode: 'hosted',
      doc_type: d.docType ?? (/polic/i.test(d.title) ? 'policy' : 'sop'), status: 'published', review_interval_months: 12,
      // The refund policy asks everyone to confirm they've read each version
      requires_acknowledgment: d.id === 'd_refund',
      owner_user_id: users[keyOfPerson(d.owner.id)] ?? null, current_version: d.version, created_by: users.me!,
      created_at: ago(60 * 24 * 120), updated_at: d.updatedAt,
    }).select('id').single(), `doc ${d.id}`) as { id: string }
    docIds[d.id] = created.id
    const rows = must(await db.from('document_section').insert(d.sections.map((s) => ({
      org_id: orgId, document_id: created.id, ordinal: s.ordinal, number: s.number, heading: s.heading, depth: 2, body: s.body, updated_at: d.updatedAt,
    }))).select('id, ordinal'), `sections ${d.id}`) as { id: string; ordinal: number }[]
    for (const s of d.sections) {
      sectionIds[s.id] = rows.find((r) => r.ordinal === s.ordinal)!.id
      sectionBody[s.id] = s.body
      sectionDoc[s.id] = d.id
    }
  }

  const policy = demoPolicy(users, docIds.d_incident!)
  const policyIssues = validate(policy, { memberIds: new Set(Object.values(users)) })
  if (policyIssues.length) throw new Error(`seed approval rules invalid: ${policyIssues[0]!.message}`)
  const policyRow = must(await db.from('approval_workflow').insert({ org_id: orgId, document_id: null, name: 'Approval rules', graph: policy as any, updated_by: users.me! }).select('id').single(), 'approval rules') as { id: string }
  const ownerOf = (docKey: string) => users[keyOfPerson(fx.documents.find((d) => d.id === docKey)!.owner.id)] ?? null
  must(await db.from('decision_authority').insert({ org_id: orgId, rules: demoAuthority(users) as any, updated_by: users.me! }).select('org_id'), 'decision authority')

  // Conversations and decisions from the fixtures
  const convIds: Record<string, string> = {}
  const msgIds: Record<string, string> = {}
  for (const c of fx.conversations) {
    const conv = must(await db.from('conversation').insert({ org_id: orgId, source: c.source, channel: c.channel, title: c.title ?? '', started_at: c.occurredAt }).select('id').single(), `conv ${c.id}`) as { id: string }
    convIds[c.id] = conv.id
    const msgs = must(await db.from('message').insert(c.messages.map((m) => ({ org_id: orgId, conversation_id: conv.id, author_name: m.author.name, author_title: m.author.role ?? '', body: m.text, sent_at: m.at }))).select('id, sent_at, body'), `msgs ${c.id}`) as { id: string; body: string }[]
    for (const m of c.messages) msgIds[m.id] = msgs.find((r) => r.body === m.text)!.id
  }
  const decIds: Record<string, string> = {}
  for (const d of fx.decisions) {
    const row = must(await db.from('decision').insert({
      org_id: orgId, ref: d.ref, conversation_id: convIds[d.conversationId]!, summary: d.summary, detail: d.rationale,
      confidence: d.confidence, status: DECISION_STATUS[d.status] ?? 'detected', impacted_teams: d.impactedTeams, detected_at: d.detectedAt,
    }).select('id').single(), `decision ${d.ref}`) as { id: string }
    decIds[d.id] = row.id
    if (d.evidenceMessageIds.length) must(await db.from('decision_evidence').insert(d.evidenceMessageIds.map((m) => ({ org_id: orgId, decision_id: row.id, message_id: msgIds[m]! }))), 'evidence')
  }

  // History: published revisions behind the current wording, newest version last
  let refNo = 4200
  const versionsByDoc = new Map<string, Past[]>()
  for (const h of HISTORY) versionsByDoc.set(sectionDoc[h.section]!, [...(versionsByDoc.get(sectionDoc[h.section]!) ?? []), h])
  for (const [docKey, list] of versionsByDoc) {
    const doc = fx.documents.find((d) => d.id === docKey)!
    list.sort((a, b) => b.daysAgo - a.daysAgo)
    for (const [i, h] of list.entries()) {
      const version = doc.version - (list.length - 1 - i)
      const when = 60 * 24 * h.daysAgo
      let decisionId = h.decisionRef ? decIds[fx.decisions.find((d) => d.ref === h.decisionRef)!.id]! : undefined
      if (!decisionId) {
        const conv = must(await db.from('conversation').insert({ org_id: orgId, source: h.source, channel: h.channel, started_at: ago(when + 30) }).select('id').single(), 'past conv') as { id: string }
        const msgs = must(await db.from('message').insert(h.messages.map(([who, text], n) => ({
          org_id: orgId, conversation_id: conv.id, author_name: PEOPLE[who]!.name, author_title: PEOPLE[who]!.title, body: text, sent_at: ago(when + 30 - n * 6),
        }))).select('id'), 'past msgs') as { id: string }[]
        const dec = must(await db.from('decision').insert({
          org_id: orgId, ref: `DEC-${900 + refNo - 4200}`, conversation_id: conv.id, summary: h.title, detail: h.rationale, confidence: 0.9,
          status: 'approved', impacted_teams: h.teams, detected_at: ago(when + 20),
        }).select('id').single(), 'past decision') as { id: string }
        must(await db.from('decision_evidence').insert(msgs.map((m) => ({ org_id: orgId, decision_id: dec.id, message_id: m.id }))), 'past evidence')
        decisionId = dec.id
      } else {
        must(await db.from('decision').update({ status: 'approved', detected_at: ago(when + 20) }).eq('id', decisionId).select('id'), 'decision approved')
      }
      const rev = must(await db.from('revision').insert({
        org_id: orgId, ref: `REV-${refNo++}`, title: h.title, decision_id: decisionId, document_id: docIds[docKey]!, section_id: sectionIds[h.section]!,
        base_version: version - 1, before: h.before, after: sectionBody[h.section]!, rationale: h.rationale, status: 'published', change_type: h.changeType,
        workflow_id: policyRow.id, created_at: ago(when + 15), published_at: ago(when - 60 * 5), published_version: version,
      }).select('id').single(), 'past revision') as { id: string }
      must(await db.from('approval').insert(h.approvers.map((a, n) => ({
        org_id: orgId, revision_id: rev.id, stage: n + 1, stage_label: n === 0 ? 'SOP owner' : 'Sign-off', mode: 'all', approver_user_id: users[a]!,
        action: 'approved', acted_by: users[a]!, acted_at: ago(when - 60 * (2 + n)),
        signed_name: PEOPLE[a]!.name, meaning: n === h.approvers.length - 1 ? 'approval' : 'review',
      }))), 'past approvals')
      must(await db.from('document_section').update({ last_revision_id: rev.id }).eq('id', sectionIds[h.section]!).select('id'), 'provenance')
      const markdown = doc.sections.map((s) => `## ${s.number} ${s.heading}\n\n${s.id === h.section ? sectionBody[s.id] : s.body}`).join('\n\n')
      must(await db.from('document_version').insert({ org_id: orgId, document_id: docIds[docKey]!, version, markdown, summary: h.title, revision_id: rev.id, created_by: users[h.approvers.at(-1)!]!, created_at: ago(when - 60 * 5) }), 'past version')
      must(await db.from('audit_event').insert([
        { org_id: orgId, actor_user_id: users[h.approvers.at(-1)!]!, actor_label: PEOPLE[h.approvers.at(-1)!]!.name, action: 'revision.published', target_type: 'document', target_id: docIds[docKey]!, target_label: doc.title, detail: { version, revision: `REV-${refNo - 1}` }, at: ago(when - 60 * 5) },
      ]), 'past audit')
    }
  }
  // Baseline version for SOPs without history in this seed
  for (const d of fx.documents) {
    if (versionsByDoc.has(d.id)) continue
    const markdown = d.sections.map((s) => `## ${s.number} ${s.heading}\n\n${s.body}`).join('\n\n')
    must(await db.from('document_version').insert({ org_id: orgId, document_id: docIds[d.id]!, version: d.version, markdown, summary: 'Imported', created_by: users.me!, created_at: d.updatedAt }), 'baseline version')
  }

  // Open revisions, routed through the real approval rules
  for (const r of fx.revisions) {
    if (HISTORY.some((h) => h.decisionRef && fx.decisions.find((d) => d.id === r.decisionId)?.ref === h.decisionRef)) continue // became history
    const decision = fx.decisions.find((d) => d.id === r.decisionId)!
    const current = sectionBody[r.sectionId]!
    const before = current
    const after = r.before === current ? r.after : current.replace(r.before, r.after)
    const stages = route(policy, {
      documentId: docIds[r.documentId]!, documentOwnerId: ownerOf(r.documentId), impactedTeams: decision.impactedTeams,
      text: `${decision.summary}\n${after}`, confidence: decision.confidence, source: changeSource(decision.source), changeType: r.changeType ?? undefined,
    })
    const rev = must(await db.from('revision').insert({
      org_id: orgId, ref: r.ref, title: r.title, decision_id: decIds[r.decisionId]!, document_id: docIds[r.documentId]!, section_id: sectionIds[r.sectionId]!,
      base_version: fx.documents.find((d) => d.id === r.documentId)!.version, before, after, rationale: r.summary,
      status: r.status === 'changes_requested' ? 'changes_requested' : 'pending', workflow_id: policyRow.id, created_at: r.createdAt,
      change_type: r.changeType ?? null, effective_on: r.effectiveOn ?? null,
    }).select('id').single(), `revision ${r.ref}`) as { id: string }
    const fixtureAction = (userId: string) => r.approvers.find((a) => users[keyOfPerson(a.person.id)] === userId)
    must(await db.from('approval').insert(stages.flatMap((st, n) => st.approvers.map((a) => {
      const f = fixtureAction(a)
      const acted = f && f.action !== 'pending'
      return {
        org_id: orgId, revision_id: rev.id, stage: n + 1, stage_label: st.label, mode: st.mode, approver_user_id: a,
        action: acted ? f!.action : 'pending', note: f?.note ?? (f?.action === 'changes_requested' ? 'Say “personal data” to match the DPA wording.' : null),
        acted_by: acted ? a : null, acted_at: acted ? ago(600) : null,
        signed_name: acted ? nameOf[a] ?? null : null, // the app records the printed name on a request for changes too
        meaning: acted && f!.action === 'approved' ? (n === stages.length - 1 ? 'approval' : 'review') : null,
      }
    }))), `approvals ${r.ref}`)
    must(await db.from('audit_event').insert([
      { org_id: orgId, actor_user_id: null, actor_label: 'Sopee', action: 'decision.detected', target_type: 'decision', target_id: decIds[r.decisionId]!, target_label: decision.ref, detail: { channel: decision.channel, confidence: decision.confidence }, at: decision.detectedAt },
      { org_id: orgId, actor_user_id: null, actor_label: 'Sopee', action: 'revision.drafted', target_type: 'revision', target_id: r.ref, target_label: r.title, detail: {}, at: r.createdAt },
    ]), 'audit')
  }

  await settleSampleDecisions(orgId, users)
  await seedDocumentControl(orgId, docIds, users, deptIds)
  await seedMeetings(db as any, orgId)
  await seedTrainings(db as any, orgId)
  await seedQuizzes(db as any, orgId)
  await seedCertificates(db as any, orgId)
  await dateNotifications(orgId)
  // Everything the seed wrote is sample data: the app labels it Sample, and visitors' copies too
  must(await db.from('organization').update({ sample_before: new Date().toISOString() }).eq('id', orgId).select('id'), 'sample date')

  console.log(`seeded "${ORG_NAME}" (${orgId}): ${fx.documents.length} SOPs, ${HISTORY.length} past changes, ${fx.decisions.length} decisions`)
  console.log(`demo login: ${emailOf('me')} (password in ${process.env.DEMO_PASSWORD ? 'DEMO_PASSWORD' : '.secrets/demo-login.txt'})`)
}

// Who settled each sample decision: the person whose message made it final. Six sample decisions
// have no conversation of their own, so each gets one message in a channel of its own, in the words
// the decision quotes.
const SETTLED_BY: Record<string, string> = {
  'DEC-1030': 'Linda Park', 'DEC-1033': 'Daniel Reyes', 'DEC-1036': 'Linda Park', 'DEC-1039': 'James Chen', 'DEC-1041': 'James Chen', 'DEC-1042': 'James Chen',
  'DEC-900': 'Daniel Reyes', 'DEC-902': 'James Chen', 'DEC-903': 'Tom Alvarez', 'DEC-904': 'James Chen', 'DEC-905': 'Aisha Bello',
}
const SETTLED_IN: Record<string, { by: string; channel: string; text: string }> = {
  'DEC-1011': { by: 'James Chen', channel: '#people-ops', text: 'We are closing on the 31st this year.' },
  'DEC-1014': { by: 'Priya Nair', channel: '#finance', text: 'Under six hours, economy.' },
  'DEC-1018': { by: 'Tom Alvarez', channel: '#security', text: 'YubiKeys for anyone with prod access by end of quarter.' },
  'DEC-1021': { by: 'Sarah Kim', channel: '#support', text: 'Enterprise gets a 2 hour first response.' },
  'DEC-1025': { by: 'Tom Alvarez', channel: '#engineering', text: 'Retros biweekly from now on.' },
  'DEC-1028': { by: 'Linda Park', channel: '#general', text: 'Starting January, no more assigned spots.' },
}

/**
 * Checks the sample decisions against the demo's decision authority rules with the same check Sopee
 * runs on every decision it detects (shared/authority), so each one says who made it and whether they
 * were allowed to. They are sample data: their wording was written for the demo, not detected.
 *
 * One that is already drafted or published although its maker wasn't allowed to must have been
 * confirmed first, so the sample records an admin who confirmed it: Linda Park, or James Chen when
 * Linda made it. One that is still open stays held, waiting for someone who may confirm it.
 */
async function settleSampleDecisions(orgId: string, users: Record<string, string>) {
  const rules = demoAuthority(users)
  const members = must(await db.from('org_member').select('user_id, display_name, title, team, role').eq('org_id', orgId), 'members') as { user_id: string; display_name: string; title: string; team: string; role: string }[]
  const person = (name: string) => members.find((m) => m.display_name === name) ?? (() => { throw new Error(`seed: no member named ${name}`) })()
  const decisions = must(await db.from('decision').select('id, ref, status, impacted_teams, detected_at').eq('org_id', orgId), 'decisions') as { id: string; ref: string; status: string; impacted_teams: string[]; detected_at: string }[]
  const revisions = must(await db.from('revision').select('decision_id, change_type, created_at').eq('org_id', orgId).order('created_at'), 'revisions') as { decision_id: string | null; change_type: string | null; created_at: string }[]
  const held: string[] = []
  for (const d of decisions) {
    const fresh = SETTLED_IN[d.ref]
    const name = fresh?.by ?? SETTLED_BY[d.ref]
    if (!name) throw new Error(`seed: who settled ${d.ref}?`)
    const maker = person(name)
    const detected = new Date(d.detected_at).getTime()
    let messageId: string
    const set: Record<string, unknown> = {}
    if (fresh) {
      const at = new Date(detected - 5 * 60_000).toISOString()
      const conv = must(await db.from('conversation').insert({ org_id: orgId, source: 'slack', channel: fresh.channel, started_at: at }).select('id').single(), `conv ${d.ref}`) as { id: string }
      const msg = must(await db.from('message').insert({ org_id: orgId, conversation_id: conv.id, author_name: maker.display_name, author_title: maker.title, body: fresh.text, sent_at: at }).select('id').single(), `message ${d.ref}`) as { id: string }
      must(await db.from('decision_evidence').insert({ org_id: orgId, decision_id: d.id, message_id: msg.id, role: 'decided' }), `evidence ${d.ref}`)
      messageId = msg.id
      set.conversation_id = conv.id
    } else {
      const evidence = must(await db.from('decision_evidence').select('message_id, message(author_name)').eq('decision_id', d.id), `evidence ${d.ref}`) as { message_id: string; message: { author_name: string } | null }[]
      const theirs = evidence.find((e) => e.message?.author_name === name)
      if (!theirs) throw new Error(`seed: ${d.ref} has no message from ${name}`)
      must(await db.from('decision_evidence').update({ role: 'decided' }).eq('decision_id', d.id).eq('message_id', theirs.message_id).select('message_id'), `evidence role ${d.ref}`)
      messageId = theirs.message_id
    }
    const first = revisions.find((r) => r.decision_id === d.id)
    const changeType = (first?.change_type ?? null) as AuthorityRule['scope']['changeTypes'][number] | null
    const v = checkAuthority(rules, { userId: maker.user_id, name: maker.display_name, title: maker.title, team: maker.team, role: maker.role as any }, { teams: d.impacted_teams, changeType })
    const open = d.status === 'detected' || d.status === 'matched'
    if (v.status !== 'authorized' && !open) {
      const confirmer = person(name === 'Linda Park' ? 'James Chen' : 'Linda Park')
      const drafted = first ? new Date(first.created_at).getTime() : detected + 120_000
      set.confirmed_by = confirmer.user_id
      set.confirmed_at = new Date(detected + Math.max(30_000, (drafted - detected) / 2)).toISOString()
    } else if (v.status !== 'authorized') held.push(d.ref)
    must(await db.from('decision').update({
      ...set, decided_by_user_id: maker.user_id, decided_by_name: maker.display_name, decided_by_title: maker.title,
      decided_message_id: messageId, authority: v.status, authority_reason: v.reason, change_type: changeType,
    }).eq('id', d.id).select('id'), `authority ${d.ref}`)
  }
  console.log(`sample decisions checked against the authority rules: ${decisions.length}, held: ${held.join(', ') || 'none'}`)
}

/**
 * Every published document's next review must be what the app itself would have set: the later of
 * its current version taking effect (publishing sets it) and its last "still current" review
 * (recording one sets it), plus the review interval. A review can't predate the version it confirms.
 */
async function assertReviewDates(orgId: string) {
  const docs = must(await db.from('document')
    .select('number, current_version, review_interval_months, next_review_on, document_version(version, created_at, effective_on), document_review(version, outcome, reviewed_at, next_review_on)')
    .eq('org_id', orgId).eq('status', 'published'), 'review dates') as {
      number: string; current_version: number; review_interval_months: number; next_review_on: string | null
      document_version: { version: number; created_at: string; effective_on: string }[]
      document_review: { version: number; outcome: string; reviewed_at: string; next_review_on: string | null }[]
    }[]
  for (const d of docs) {
    for (const r of d.document_review) {
      const v = d.document_version.find((x) => x.version === r.version)
      if (!v || r.reviewed_at < v.created_at) throw new Error(`${d.number}: a review on ${r.reviewed_at.slice(0, 10)} confirms version ${r.version}, which didn't exist yet`)
    }
    const v = d.document_version.find((x) => x.version === d.current_version)
    const events = [
      ...(v ? [{ at: v.created_at, next: addMonths(v.effective_on, d.review_interval_months) }] : []),
      ...d.document_review.filter((r) => r.outcome === 'current').map((r) => ({ at: r.reviewed_at, next: r.next_review_on })),
    ].sort((a, b) => b.at.localeCompare(a.at))
    if (events[0] && events[0].next !== d.next_review_on) throw new Error(`${d.number}: next review ${d.next_review_on}, but its history gives ${events[0].next}`)
  }
}

// ── document control: review dates, a review, read receipts, a draft ───────────────────────
async function seedDocumentControl(orgId: string, docIds: Record<string, string>, users: Record<string, string>, deptIds: Record<string, string>) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
  const current = must(await db.from('document').select('id, current_version, review_interval_months, document_version(version, effective_on)').eq('org_id', orgId), 'versions') as
    { id: string; current_version: number; review_interval_months: number; document_version: { version: number; effective_on: string }[] }[]
  for (const d of current) {
    const v = d.document_version.find((x) => x.version === d.current_version)
    if (v) must(await db.from('document').update({ next_review_on: addMonths(v.effective_on, d.review_interval_months) }).eq('id', d.id).select('id'), 'next review')
  }
  // One document overdue for review and one due soon, from their own history (the fixtures date
  // them): the vendor review SOP took effect 15 months ago and its owner last confirmed it 13
  // months ago; the shipping SOP hasn't changed for 345 days. Nothing here overrides a date.
  const overdueKey = 'd_vendor'
  const overdueDoc = fx.documents.find((d) => d.id === overdueKey)!
  const overdueOwner = users[keyOfPerson(overdueDoc.owner.id)] ?? users.me!
  const lastReview = addMonths(today, -13)
  must(await db.from('document').update({ next_review_on: addMonths(lastReview, 12) }).eq('id', docIds[overdueKey]!).select('id'), 'overdue review')
  must(await db.from('document_review').insert({
    org_id: orgId, document_id: docIds[overdueKey]!, version: overdueDoc.version, outcome: 'current', note: null,
    reviewed_by: overdueOwner, signed_name: personName(overdueOwner, users), next_review_on: addMonths(lastReview, 12), reviewed_at: `${lastReview}T15:00:00Z`,
  }), 'past review')
  await assertReviewDates(orgId)
  // Read receipts on the refund policy's current version: most have read it, the demo user hasn't yet
  const refund = fx.documents.find((d) => d.id === 'd_refund')
  if (refund && docIds.d_refund) {
    const readers = ['linda', 'sarah', 'james', 'michael'].filter((k) => users[k])
    must(await db.from('document_acknowledgment').insert(readers.map((k, i) => ({
      org_id: orgId, document_id: docIds.d_refund!, version: refund.version, user_id: users[k]!, signed_name: PEOPLE[k]!.name, acknowledged_at: ago(60 * (30 - i * 5)),
    }))), 'acknowledgments')
  }
  // A checklist still being written: never published, so only editors see it
  const markdown = [
    '## 1. When to use this checklist', 'Every time a new supplier is set up to receive payments.',
    '## 2. Checklist', '- [ ] W-9 or W-8BEN received and filed', '- [ ] Bank details confirmed by phone with a known contact', '- [ ] Sanctions screening passed', '- [ ] Contract signed and stored in the contracts folder',
    '## 3. Sign-off', 'The finance lead confirms the checklist is complete in the vendor record.',
  ].join('\n\n')
  const draftDoc = must(await db.from('document').insert({
    org_id: orgId, title: 'Vendor onboarding checklist', department_id: deptIds.Finance ?? deptIds.Operations!, doc_type: 'checklist', status: 'draft',
    platform: 'sopee', sync_mode: 'hosted', owner_user_id: users.priya ?? users.me!, current_version: 0, review_interval_months: 12, created_by: users.me!,
  }).select('id, number').single(), 'draft document') as { id: string; number: string }
  const sections = sectionize(markdown).map((s) => ({ number: s.number, heading: s.heading, depth: s.depth, body: s.body }))
  must(await db.from('revision').insert({
    org_id: orgId, ref: 'REV-4300', kind: 'document', status: 'draft', title: '', document_id: draftDoc.id, section_id: null, base_version: 0,
    before: '', after: markdown, sections: sections as any, rationale: '', proposed_by: users.priya ?? users.me!, created_at: ago(60 * 26),
  }), 'draft revision')
  must(await db.from('audit_event').insert({
    org_id: orgId, actor_user_id: users.priya ?? users.me!, actor_label: PEOPLE.priya?.name ?? PEOPLE.me!.name, action: 'document.created', target_type: 'document',
    target_id: draftDoc.id, target_label: `${draftDoc.number} Vendor onboarding checklist`, detail: { origin: 'checklist' }, at: ago(60 * 26),
  }), 'draft audit')
}
/**
 * The database told everyone what needs them as the seed wrote it: approvers whose turn it is, and
 * members asked to confirm reading the refund policy. Each is dated to when what it tells of
 * happened, as it would have been, so the bell reads in order and reminders come due as they would
 * have. Those who already confirmed reading weren't left a notice still asking them to.
 */
async function dateNotifications(orgId: string) {
  const notices = must(await db.from('notification').select('id, user_id, kind, subject_id, dedupe_key, detail').eq('org_id', orgId), 'notifications') as
    { id: string; user_id: string; kind: string; subject_id: string; dedupe_key: string; detail: { version?: number } }[]
  const revs = must(await db.from('revision').select('id, created_at').eq('org_id', orgId), 'revision dates') as { id: string; created_at: string }[]
  const versions = must(await db.from('document_version').select('document_id, version, created_at').eq('org_id', orgId), 'version dates') as { document_id: string; version: number; created_at: string }[]
  const reads = must(await db.from('document_acknowledgment').select('document_id, version, user_id').eq('org_id', orgId), 'reads') as { document_id: string; version: number; user_id: string }[]
  for (const n of notices) {
    if (n.kind === 'approval') {
      const at = revs.find((r) => r.id === n.subject_id)?.created_at
      if (!at) continue
      must(await db.from('notification').update({ created_at: at }).eq('id', n.id).select('id'), 'date approval notice')
      must(await db.from('approval').update({ notified_at: at }).eq('id', n.dedupe_key.slice('approval:'.length)).select('id'), 'date approval turn')
    } else if (n.kind === 'acknowledge') {
      if (reads.some((r) => r.document_id === n.subject_id && r.version === n.detail.version && r.user_id === n.user_id)) {
        must(await db.from('notification').delete().eq('id', n.id).select('id'), 'read notice')
        continue
      }
      const at = versions.find((v) => v.document_id === n.subject_id && v.version === n.detail.version)?.created_at
      if (at) must(await db.from('notification').update({ created_at: at }).eq('id', n.id).select('id'), 'date read notice')
    }
  }
}

function personName(userId: string, users: Record<string, string>) {
  const key = Object.entries(users).find(([, id]) => id === userId)?.[0]
  return (key && PEOPLE[key]?.name) || 'Unknown'
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
