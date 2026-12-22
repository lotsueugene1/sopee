// Proves the database's access rules as real users through the Data API (SQL bypasses RLS).
//   node scripts/check-access.mjs            (local stack must be running)
// Creates two throwaway users and one organization, checks every rule, then deletes them all.
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { addMonths } from '../shared/library.ts'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

const url = process.env.AMPLIFY_BACKEND_URL ?? JSON.parse(readFileSync(new URL('../amplify.local.json', import.meta.url), 'utf8')).local.endpoint
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? 'hpk_v1.local'
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) throw new Error(`Refusing to run against a non-local backend: ${url}`)

const admin = createServerAdmin({ baseUrl: `${url}/auth` })
const service = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
const tag = randomBytes(4).toString('hex')
const users = []
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  → ${detail}`}`)
  if (!ok) failures++
}

async function makeUser(label) {
  const email = `sopee-check-${tag}-${label}@example.com`
  const password = randomBytes(18).toString('base64url')
  const { data, error } = await admin.createUser({ email, password, name: `Check ${label.toUpperCase()}`, data: { emailVerified: true } })
  if (error) throw new Error(`createUser ${label}: ${error.code ?? error.message}`)
  users.push(data.user ?? data)
  const client = createClient(url, key)
  const signIn = await client.auth.signIn.email({ email, password })
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.code ?? signIn.error.message}`)
  return { client, email, id: (data.user ?? data).id }
}

let orgId
try {
  const A = await makeUser('a')
  const B = await makeUser('b')
  const anon = createClient(url, key)

  // Organizations
  const created = await A.client.rpc('create_organization', { org_name: `Check org ${tag}` })
  orgId = created.data
  check('A creates an organization (and becomes owner)', !created.error && typeof orgId === 'string', JSON.stringify(created.error))
  const aOrgs = await A.client.from('organization').select('id')
  check('A sees the organization', aOrgs.data?.some((o) => o.id === orgId), JSON.stringify(aOrgs))
  const bOrgs = await B.client.from('organization').select('id').eq('id', orgId)
  check('B (not a member) sees nothing', bOrgs.data?.length === 0, JSON.stringify(bOrgs))
  const anonOrgs = await anon.from('organization').select('id')
  check('Signed out: permission denied', anonOrgs.error?.code === '42501', JSON.stringify(anonOrgs))
  const wf = await A.client.from('approval_workflow').select('id, graph').eq('org_id', orgId)
  check('New organization gets default approval rules (the SOP owner approves)', wf.data?.length === 1 && wf.data[0].graph.version === 2 && wf.data[0].graph.fallback[0]?.approvers[0] === 'owner:document', JSON.stringify(wf))

  // Content isolation
  const aDoc = await A.client.from('document').insert({ org_id: orgId, title: 'Check SOP' }).select('id')
  check('Browsers cannot create documents directly, even owners (the server numbers and routes them)', !!aDoc.error, JSON.stringify(aDoc))
  const doc = await service.from('document').insert({ org_id: orgId, title: 'Check SOP', created_by: A.id, owner_user_id: A.id }).select('id, number, department_id').single()
  check('The server creates a document; it is numbered in General', !doc.error && /^GEN-001$/.test(doc.data?.number ?? ''), JSON.stringify(doc))
  const bDoc = await B.client.from('document').insert({ org_id: orgId, title: 'Intruder SOP' }).select('id')
  check('B cannot add an SOP to an organization it is not in', !!bDoc.error, JSON.stringify(bDoc))
  const bReadDoc = await B.client.from('document').select('id').eq('org_id', orgId)
  check('B cannot read its SOPs', bReadDoc.data?.length === 0, JSON.stringify(bReadDoc))

  // Invitations
  const inv = await A.client.from('invitation').insert({ org_id: orgId, email: B.email.toUpperCase(), role: 'approver' }).select('id, token').single()
  check('A invites B', !inv.error && inv.data.token.length === 64, JSON.stringify(inv.error))
  const bInv = await B.client.from('invitation').select('token').eq('org_id', orgId)
  check('B cannot list invitations (tokens stay with admins)', bInv.data?.length === 0, JSON.stringify(bInv))
  const preview = await anon.rpc('invitation_preview', { invite_token: inv.data.token })
  check('Anyone with the link sees who invited them', preview.data?.[0]?.org_name === `Check org ${tag}`, JSON.stringify(preview))
  const wrongToken = await anon.rpc('invitation_preview', { invite_token: 'x'.repeat(64) })
  check('A wrong token shows nothing', wrongToken.data?.length === 0, JSON.stringify(wrongToken))
  const C = await makeUser('c')
  const stolen = await C.client.rpc('accept_invitation', { invite_token: inv.data.token })
  check('Someone else cannot use B’s invitation', !!stolen.error, JSON.stringify(stolen))
  const accepted = await B.client.rpc('accept_invitation', { invite_token: inv.data.token })
  check('B accepts and joins', accepted.data === orgId, JSON.stringify(accepted))
  const again = await B.client.rpc('accept_invitation', { invite_token: inv.data.token })
  check('An invitation works once', !!again.error, JSON.stringify(again))
  const bReadNow = await B.client.from('document').select('id').eq('org_id', orgId)
  check('B now reads the SOPs', bReadNow.data?.length === 1, JSON.stringify(bReadNow))
  const members = await B.client.from('org_member').select('user_id, role').eq('org_id', orgId)
  check('Members see each other', members.data?.length === 2, JSON.stringify(members))

  // Roles
  const rename = await B.client.from('organization').update({ name: 'Hijacked' }).eq('id', orgId).select()
  check('An approver cannot rename the organization', rename.data?.length === 0, JSON.stringify(rename))
  const promote = await B.client.from('org_member').update({ role: 'admin' }).eq('org_id', orgId).eq('user_id', B.id).select()
  check('B cannot promote itself', promote.data?.length === 0, JSON.stringify(promote))
  const demoteOwner = await B.client.from('org_member').delete().eq('org_id', orgId).eq('user_id', A.id).select()
  check('B cannot remove the owner', demoteOwner.data?.length === 0, JSON.stringify(demoteOwner))
  await A.client.from('org_member').update({ role: 'viewer' }).eq('org_id', orgId).eq('user_id', B.id)
  const viewerWrite = await B.client.from('document').insert({ org_id: orgId, title: 'Viewer SOP' }).select('id')
  check('A viewer cannot add SOPs', !!viewerWrite.error, JSON.stringify(viewerWrite))
  const toOwner = await A.client.from('org_member').update({ role: 'owner' }).eq('org_id', orgId).eq('user_id', B.id).select()
  check('Nobody is promoted to owner', !!toOwner.error || toOwner.data?.length === 0, JSON.stringify(toOwner))
  await A.client.from('org_member').update({ role: 'approver' }).eq('org_id', orgId).eq('user_id', B.id)

  // A shared demo workspace keeps its people: even its owner can't change roles or remove anyone
  const unlock = await A.client.from('organization').update({ members_locked: false }).eq('id', orgId).select()
  check('Browsers cannot change the members lock', !!unlock.error, JSON.stringify(unlock))
  await service.from('organization').update({ members_locked: true }).eq('id', orgId)
  const lockedRole = await A.client.from('org_member').update({ role: 'viewer' }).eq('org_id', orgId).eq('user_id', B.id).select()
  check('A locked workspace refuses role changes', lockedRole.error?.code === '42501' && /shared demo/.test(lockedRole.error?.message ?? ''), JSON.stringify(lockedRole))
  const lockedRemove = await A.client.from('org_member').delete().eq('org_id', orgId).eq('user_id', B.id).select()
  check('A locked workspace refuses removing members', lockedRemove.error?.code === '42501', JSON.stringify(lockedRemove))
  const stillThere = await A.client.from('org_member').select('role').eq('org_id', orgId).eq('user_id', B.id).single()
  check('…and nothing changed', stillThere.data?.role === 'approver', JSON.stringify(stillThere))
  // …and its approval rules, which browsers otherwise save directly
  const rulesRow = (await A.client.from('approval_workflow').select('id, name').eq('org_id', orgId).is('document_id', null).single()).data
  const lockedRuleEdit = await A.client.from('approval_workflow').update({ name: 'Changed by a visitor' }).eq('id', rulesRow?.id).select()
  check('A locked workspace refuses changing approval rules, even for its owner', lockedRuleEdit.error?.code === '42501' && /shared demo/.test(lockedRuleEdit.error?.message ?? ''), JSON.stringify(lockedRuleEdit))
  const lockedRuleAdd = await A.client.from('approval_workflow').insert({ org_id: orgId, document_id: null, graph: { version: 2, rules: [], fallback: [] }, name: 'Extra rules' }).select()
  check('A locked workspace refuses adding approval rules', !!lockedRuleAdd.error, JSON.stringify(lockedRuleAdd))
  const lockedRuleDelete = await A.client.from('approval_workflow').delete().eq('id', rulesRow?.id).select()
  check('A locked workspace refuses deleting approval rules', !!lockedRuleDelete.error, JSON.stringify(lockedRuleDelete))
  const rulesAfter = await A.client.from('approval_workflow').select('id, name').eq('id', rulesRow?.id).single()
  check('…and the approval rules are unchanged', rulesAfter.data?.name === rulesRow?.name, JSON.stringify(rulesAfter))
  await service.from('organization').update({ members_locked: false }).eq('id', orgId)
  const unlockedRuleEdit = await A.client.from('approval_workflow').update({ name: rulesRow?.name }).eq('id', rulesRow?.id).select()
  check('An unlocked workspace still allows saving approval rules', unlockedRuleEdit.data?.length === 1, JSON.stringify(unlockedRuleEdit))
  const unlockedRole = await A.client.from('org_member').update({ title: 'Checker' }).eq('org_id', orgId).eq('user_id', B.id).select()
  check('An unlocked workspace still allows member changes', unlockedRole.data?.length === 1, JSON.stringify(unlockedRole))

  // Assistant conversations and ratings belong to the person who had them, owners included
  const convo = await B.client.from('assistant_conversation').insert({ org_id: orgId, title: 'B private', turns: [], history: [], notes: [] }).select('id, user_id').single()
  check('A member saves an assistant conversation, as themselves', !convo.error && convo.data.user_id === B.id, JSON.stringify(convo))
  const ownerReads = await A.client.from('assistant_conversation').select('id').eq('org_id', orgId)
  check('Nobody else reads it, not even the workspace owner', ownerReads.data?.length === 0, JSON.stringify(ownerReads))
  const ownerEdits = await A.client.from('assistant_conversation').update({ title: 'Read you' }).eq('id', convo.data?.id).select()
  check('…or changes it', !!ownerEdits.error || ownerEdits.data?.length === 0, JSON.stringify(ownerEdits))
  const ownerDeletes = await A.client.from('assistant_conversation').delete().eq('id', convo.data?.id).select()
  check('…or deletes it', !!ownerDeletes.error || ownerDeletes.data?.length === 0, JSON.stringify(ownerDeletes))
  const forgedConvo = await A.client.from('assistant_conversation').insert({ org_id: orgId, user_id: B.id, title: 'Forged' }).select()
  check('Nobody saves a conversation as someone else', !!forgedConvo.error, JSON.stringify(forgedConvo))
  const handedOver = await B.client.from('assistant_conversation').update({ user_id: A.id, title: 'Renamed' }).eq('id', convo.data?.id).select('user_id, title').single()
  check('A conversation stays with its owner when updated', handedOver.data?.user_id === B.id && handedOver.data?.title === 'Renamed', JSON.stringify(handedOver))
  const outsiderConvo = await C.client.from('assistant_conversation').insert({ org_id: orgId, title: 'Outsider' }).select()
  check('Someone outside the workspace cannot save a conversation in it', !!outsiderConvo.error, JSON.stringify(outsiderConvo))
  const rating = await B.client.from('assistant_feedback').insert({ org_id: orgId, conversation_id: convo.data?.id, turn_id: 'check-turn', rating: -1, reason: 'wrong' }).select('user_id').single()
  check('A member rates an answer', !rating.error && rating.data.user_id === B.id, JSON.stringify(rating))
  const ownerRatings = await A.client.from('assistant_feedback').select('id').eq('org_id', orgId)
  check('Ratings are private to the person too', ownerRatings.data?.length === 0, JSON.stringify(ownerRatings))
  const badRating = await B.client.from('assistant_feedback').insert({ org_id: orgId, turn_id: 'check-turn-2', rating: 5 }).select()
  check('A rating is up or down, nothing else', !!badRating.error, JSON.stringify(badRating))

  // Revisions and approvals
  const aSec = await A.client.from('document_section').insert({ org_id: orgId, document_id: doc.data.id, ordinal: 0, number: '1', heading: 'Refunds', body: 'Refunds within 30 days.' }).select('id')
  check('Browsers cannot add sections directly', !!aSec.error, JSON.stringify(aSec))
  const sec = await service.from('document_section').insert({ org_id: orgId, document_id: doc.data.id, ordinal: 0, number: '1', heading: 'Refunds', body: 'Refunds within 30 days.' }).select('id').single()
  const browserConv = await A.client.from('conversation').insert({ org_id: orgId, source: 'slack', channel: '#ops' }).select('id')
  check('Browsers cannot add conversations (Sopee’s importers do)', !!browserConv.error, JSON.stringify(browserConv))
  const conv = await service.from('conversation').insert({ org_id: orgId, source: 'slack', channel: '#ops' }).select('id').single()

  // Meetings: consent records and transcripts are written by the server only; retention hides expired lines
  const forgedMeeting = await A.client.from('meeting').insert({ org_id: orgId, url: 'https://zoom.us/j/1', platform: 'zoom', consent_attested_at: new Date().toISOString() }).select('id')
  check('Browsers cannot create meetings or forge a consent record', !!forgedMeeting.error, JSON.stringify(forgedMeeting))
  const noConsent = await service.from('meeting').insert({ org_id: orgId, url: 'https://zoom.us/j/2', platform: 'zoom', requested_by: A.id }).select('id')
  check('A meeting needs a consent confirmation, even from the server', /meeting_consent_attested/.test(JSON.stringify(noConsent.error)), JSON.stringify(noConsent))
  const meeting = await service.from('meeting').insert({ org_id: orgId, url: 'https://zoom.us/j/3', platform: 'zoom', consent_attested_at: new Date().toISOString(), provider: 'recall', external_id: `bot-${tag}`, requested_by: A.id }).select('id').single()
  check('The server records a meeting with its consent confirmation', !meeting.error, JSON.stringify(meeting.error))
  const editMeeting = await A.client.from('meeting').update({ consent_attested_at: null }).eq('id', meeting.data.id).select()
  check('Browsers cannot edit a meeting’s consent record', !!editMeeting.error || editMeeting.data?.length === 0, JSON.stringify(editMeeting))
  const mConv = await service.from('conversation').insert({ org_id: orgId, source: 'meeting', channel: 'Standup' }).select('id').single()
  await service.from('message').insert([
    { org_id: orgId, conversation_id: mConv.data.id, author_name: 'Old', body: 'said 40 days ago', sent_at: new Date(Date.now() - 40 * 86_400_000).toISOString() },
    { org_id: orgId, conversation_id: mConv.data.id, author_name: 'New', body: 'said today', sent_at: new Date().toISOString() },
  ])
  const bRetention = await B.client.from('organization').update({ meeting_retention_days: 3650, handles_phi: false }).eq('id', orgId).select()
  check('An approver cannot change meeting privacy settings', bRetention.data?.length === 0, JSON.stringify(bRetention))
  const aRetention = await A.client.from('organization').update({ meeting_retention_days: 30, handles_phi: true }).eq('id', orgId).select('meeting_retention_days, handles_phi').single()
  check('An owner sets transcript retention and the PHI flag', aRetention.data?.meeting_retention_days === 30 && aRetention.data?.handles_phi === true, JSON.stringify(aRetention))
  const visible = await B.client.from('message').select('body').eq('conversation_id', mConv.data.id)
  check('Members no longer see transcript lines past retention', visible.data?.length === 1 && visible.data[0].body === 'said today', JSON.stringify(visible))
  const forgedExpiry = await A.client.from('message').update({ expires_at: null }).eq('conversation_id', mConv.data.id).select()
  check('Browsers cannot extend a transcript line’s expiry', !!forgedExpiry.error || forgedExpiry.data?.length === 0, JSON.stringify(forgedExpiry))
  const memberPurge = await A.client.rpc('purge_expired_transcripts')
  check('Members cannot run the retention purge', !!memberPurge.error, JSON.stringify(memberPurge))
  const purge = await service.rpc('purge_expired_transcripts')
  const left = await service.from('message').select('body').eq('conversation_id', mConv.data.id)
  check('The server’s purge deletes expired lines only', purge.data >= 1 && left.data?.length === 1, JSON.stringify({ purge, left }))
  const forgedDecision = await A.client.from('decision').insert({ org_id: orgId, ref: 'DEC-0', conversation_id: conv.data.id, summary: 'Forged', confidence: 1, authority: 'authorized' }).select('id')
  check('Browsers cannot create decisions, even owners (Sopee’s server detects and checks them)', !!forgedDecision.error, JSON.stringify(forgedDecision))
  const dec = await service.from('decision').insert({ org_id: orgId, ref: 'DEC-1', conversation_id: conv.data.id, summary: '14 days', confidence: 0.9 }).select('id').single()
  const forgedAuthority = await A.client.from('decision').update({ authority: 'authorized', confirmed_at: new Date().toISOString() }).eq('id', dec.data.id).select('id')
  check('Nobody can mark a decision authorized or confirmed from the browser', !!forgedAuthority.error || forgedAuthority.data?.length === 0, JSON.stringify(forgedAuthority))
  const msg = await service.from('message').insert({ org_id: orgId, conversation_id: conv.data.id, author_name: 'Check', body: 'Let’s do 14 days.', sent_at: new Date().toISOString() }).select('id').single()
  if (!dec.data || !msg.data) throw new Error(`decision or message: ${JSON.stringify({ dec: dec.error, msg: msg.error })}`)
  const forgedEvidence = await A.client.from('decision_evidence').insert({ org_id: orgId, decision_id: dec.data.id, message_id: msg.data.id, role: 'decided' }).select()
  check('Browsers cannot add evidence to a decision', !!forgedEvidence.error, JSON.stringify(forgedEvidence))
  const rules = await service.from('decision_authority').insert({ org_id: orgId, rules: [{ id: 'r', who: { people: [], titles: [], teams: [], roles: ['owner'] }, scope: { teams: [], changeTypes: [] } }] }).select('org_id')
  const readRules = await A.client.from('decision_authority').select('rules').eq('org_id', orgId)
  check('Members read their workspace’s decision authority rules', !rules.error && readRules.data?.length === 1, JSON.stringify({ rules: rules.error, readRules }))
  const writeRules = await A.client.from('decision_authority').update({ rules: [] }).eq('org_id', orgId).select()
  check('Decision authority rules are saved only through the server, even by owners', !!writeRules.error || writeRules.data?.length === 0, JSON.stringify(writeRules))
  // The save route refuses in a locked workspace (the shared demo). Needs the local app running.
  const appUrl = process.env.APP_URL ?? 'http://localhost:3004'
  const token = (await A.client.auth.getSession()).data?.session?.access_token
  const saveRules = (body) => fetch(`${appUrl}/api/decisions/authority`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
  const appUp = await fetch(`${appUrl}/login`).then((r) => r.ok, () => false)
  if (appUp && token) {
    const ownerOnly = [{ id: 'owners', who: { people: [], titles: [], teams: [], roles: ['owner'] }, scope: { teams: [], changeTypes: [] }, note: '' }]
    await service.from('organization').update({ members_locked: true }).eq('id', orgId)
    const lockedSave = await saveRules({ orgId, rules: [...ownerOnly, { ...ownerOnly[0], id: 'admins', who: { ...ownerOnly[0].who, roles: ['admin'] } }] })
    const lockedText = await lockedSave.text()
    const afterLocked = await service.from('decision_authority').select('rules').eq('org_id', orgId).single()
    check('A locked workspace refuses saving decision authority rules, even for its owner', lockedSave.status === 403 && /shared demo/.test(lockedText) && afterLocked.data?.rules?.length === 1, `${lockedSave.status} ${lockedText.slice(0, 160)}`)
    await service.from('organization').update({ members_locked: false }).eq('id', orgId)
    const unlockedSave = await saveRules({ orgId, rules: ownerOnly })
    check('An unlocked workspace saves decision authority rules through the server', unlockedSave.status === 200, `${unlockedSave.status} ${(await unlockedSave.text()).slice(0, 160)}`)
  } else console.log(`SKIP  The decision authority save route (no app at ${appUrl})`)
  const outsiderRules = await C.client.from('decision_authority').select('rules').eq('org_id', orgId)
  check('Outsiders cannot read a workspace’s decision authority rules', outsiderRules.data?.length === 0 || !!outsiderRules.error, JSON.stringify(outsiderRules))
  for (const table of ['job', 'webhook_event', 'external_identity']) {
    const r = await A.client.from(table).select('*').limit(1)
    check(`${table} is unreachable from the browser`, r.error?.code === '42501', JSON.stringify(r))
  }
  const claim = await A.client.rpc('claim_jobs', { p_kinds: ['detect_decisions'] })
  check('Browsers cannot claim background jobs', !!claim.error, JSON.stringify(claim))
  const forged = await A.client.from('revision').insert({ org_id: orgId, ref: 'REV-X', title: 'x', decision_id: dec.data.id, document_id: doc.data.id, section_id: sec.data.id, base_version: 1, before: 'Refunds within 30 days.', after: 'x', status: 'published' }).select('id')
  check('A revision cannot be created already published', !!forged.error, JSON.stringify(forged))
  const direct = await A.client.from('revision').insert({ org_id: orgId, ref: 'REV-D', title: 'x', decision_id: dec.data.id, document_id: doc.data.id, section_id: sec.data.id, base_version: 1, before: 'Refunds within 30 days.', after: 'x' }).select('id')
  check('Browsers cannot create revisions directly (the server routes them)', !!direct.error, JSON.stringify(direct))
  // Revisions and their approval stages are created by server code (service_role), as POST /api/revisions does
  const rev = await service.from('revision').insert({ org_id: orgId, ref: 'REV-1', title: '14-day refunds', decision_id: dec.data.id, document_id: doc.data.id, section_id: sec.data.id, base_version: 1, before: 'Refunds within 30 days.', after: 'Refunds within 14 days.' }).select('id').single()
  check('The server creates a revision', !rev.error, JSON.stringify(rev.error))
  const forgedApproval = await A.client.from('approval').insert({ org_id: orgId, revision_id: rev.data.id, stage: 1, approver_user_id: A.id }).select('id')
  check('Browsers cannot add approvers to a revision', !!forgedApproval.error, JSON.stringify(forgedApproval))
  const ap = await service.from('approval').insert([
    { org_id: orgId, revision_id: rev.data.id, stage: 1, stage_label: 'Ops', mode: 'all', approver_user_id: B.id },
    { org_id: orgId, revision_id: rev.data.id, stage: 2, stage_label: 'Owner', mode: 'all', approver_user_id: A.id },
  ]).select('id')
  check('Approval stages are created', ap.data?.length === 2, JSON.stringify(ap.error))
  const directPublish = await A.client.from('revision').update({ status: 'published' }).eq('id', rev.data.id).select()
  check('Status cannot be set directly', !!directPublish.error, JSON.stringify(directPublish))
  const bAll = await B.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'approve_all' })
  check('An approver cannot approve on behalf of others', !!bAll.error, JSON.stringify(bAll))
  const cAct = await C.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'approve' })
  check('An outsider cannot approve', !!cAct.error, JSON.stringify(cAct))
  const changes = await B.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'request_changes', p_note: 'Say business days' })
  check('B requests changes', changes.data === 'changes_requested', JSON.stringify(changes))
  await A.client.from('revision').update({ after: 'Refunds within 14 business days.' }).eq('id', rev.data.id)
  const reopened = await A.client.from('revision').select('status, approval(action, stage)').eq('id', rev.data.id).single()
  check('Editing the draft reopens it', reopened.data?.status === 'pending' && reopened.data.approval.every((x) => x.action === 'pending'), JSON.stringify(reopened))
  const bOk = await B.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'approve' })
  check('B approves stage 1; stage 2 waits', bOk.data === 'pending', JSON.stringify(bOk))
  const bTwice = await B.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'approve' })
  check('B cannot approve stage 2 for A', !!bTwice.error, JSON.stringify(bTwice))
  const aOk = await A.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'approve' })
  check('A approves; the revision publishes', aOk.data === 'published', JSON.stringify(aOk))
  const after = await A.client.from('document').select('current_version, document_section(body, last_revision_id), document_version(version)').eq('id', doc.data.id).single()
  check('The SOP is on version 2 with the new text', after.data?.current_version === 2 && after.data.document_section[0].body === 'Refunds within 14 business days.' && after.data.document_version.some((v) => v.version === 2), JSON.stringify(after))
  const clock = await service.from('document').select('next_review_on, review_interval_months, document_version(version, effective_on)').eq('id', doc.data.id).single()
  const v2 = clock.data?.document_version.find((v) => v.version === 2)
  check('Publishing restarts the review clock from the day the version takes effect', !!v2 && clock.data.next_review_on === addMonths(v2.effective_on, clock.data.review_interval_months), JSON.stringify(clock.data))

  // Drift protection: a second draft written against the old text is refused, not overwritten.
  const rev2 = await service.from('revision').insert({ org_id: orgId, ref: 'REV-2', title: 'old base', decision_id: dec.data.id, document_id: doc.data.id, section_id: sec.data.id, base_version: 1, before: 'Refunds within 30 days.', after: 'Refunds within 60 days.' }).select('id').single()
  await service.from('approval').insert({ org_id: orgId, revision_id: rev2.data.id, stage: 1, mode: 'all', approver_user_id: A.id })
  const stale = await A.client.rpc('act_on_revision', { p_revision: rev2.data.id, p_action: 'approve' })
  check('A draft based on outdated text is marked stale, not published', stale.data === 'stale', JSON.stringify(stale))

  // Self-approval: refused unless the approval rules allowed it when the change was sent
  const own = await service.from('revision').insert({ org_id: orgId, ref: 'REV-3', title: 'own change', document_id: doc.data.id, section_id: sec.data.id, base_version: 2, before: 'Refunds within 14 business days.', after: 'Refunds within 21 business days.', proposed_by: A.id }).select('id').single()
  await service.from('approval').insert({ org_id: orgId, revision_id: own.data.id, stage: 1, mode: 'all', approver_user_id: A.id })
  const ownApprove = await A.client.rpc('act_on_revision', { p_revision: own.data.id, p_action: 'approve' })
  check('Nobody approves a change they proposed', ownApprove.error?.code === '42501', JSON.stringify(ownApprove))
  const ownAll = await A.client.rpc('act_on_revision', { p_revision: own.data.id, p_action: 'approve_all' })
  check('Not even as an admin approving for everyone', ownAll.error?.code === '42501', JSON.stringify(ownAll))
  const forgeSelf = await A.client.from('revision').update({ self_approval: true }).eq('id', own.data.id).select('id')
  check('Browsers cannot switch self-approval on', !!forgeSelf.error || forgeSelf.data?.length === 0, JSON.stringify(forgeSelf))
  await service.from('revision').update({ self_approval: true }).eq('id', own.data.id)
  const allowed = await A.client.rpc('act_on_revision', { p_revision: own.data.id, p_action: 'approve' })
  check('When the rules allowed it, the proposer can approve', allowed.data === 'published', JSON.stringify(allowed))

  // An open request for changes holds the chain: a later step can't publish past it
  const held = await service.from('revision').insert({ org_id: orgId, ref: 'REV-4', title: 'held', document_id: doc.data.id, section_id: sec.data.id, base_version: 3, before: 'Refunds within 21 business days.', after: 'Refunds within 30 business days.' }).select('id').single()
  await service.from('approval').insert([
    { org_id: orgId, revision_id: held.data.id, stage: 1, stage_label: 'Ops', mode: 'all', approver_user_id: B.id },
    { org_id: orgId, revision_id: held.data.id, stage: 2, stage_label: 'Owner', mode: 'all', approver_user_id: A.id },
  ])
  await B.client.rpc('act_on_revision', { p_revision: held.data.id, p_action: 'request_changes', p_note: 'Too long' })
  await A.client.from('revision').update({ title: 'held, shorter' }).eq('id', held.data.id)
  const reasked = await A.client.from('revision').select('status, approval(action, note, approver_user_id)').eq('id', held.data.id).single()
  const bRow = reasked.data?.approval.find((x) => x.approver_user_id === B.id)
  check('Editing the title also sends it back to whoever asked, with their note kept', reasked.data?.status === 'pending' && bRow?.action === 'pending' && bRow?.note === 'Too long', JSON.stringify(reasked))
  await B.client.rpc('act_on_revision', { p_revision: held.data.id, p_action: 'request_changes', p_note: 'Still too long' })
  const pastRequest = await A.client.rpc('act_on_revision', { p_revision: held.data.id, p_action: 'approve', p_note: 'Covering for B' })
  check('A request for changes is not skipped: approving the last step does not publish past it', pastRequest.data === 'pending', JSON.stringify(pastRequest))

  // Admin override: approving for other approvers needs a reason, written on each step and in the audit log
  const over = await service.from('revision').insert({ org_id: orgId, ref: 'REV-OVR', title: 'override', document_id: doc.data.id, section_id: sec.data.id, base_version: 3, before: 'Refunds within 21 business days.', after: 'Refunds within 10 business days.' }).select('id').single()
  await service.from('approval').insert({ org_id: orgId, revision_id: over.data.id, stage: 1, stage_label: 'Ops', mode: 'all', approver_user_id: B.id })
  const noReason = await A.client.rpc('act_on_revision', { p_revision: over.data.id, p_action: 'approve_all', p_note: '   ' })
  check('An admin override without a reason is refused', noReason.error?.code === '22023', JSON.stringify(noReason))
  const notTurnNoReason = await A.client.rpc('act_on_revision', { p_revision: over.data.id, p_action: 'approve' })
  check('So is approving someone else’s step without one', notTurnNoReason.error?.code === '22023', JSON.stringify(notTurnNoReason))
  const withReason = await A.client.rpc('act_on_revision', { p_revision: over.data.id, p_action: 'approve_all', p_note: 'B is on leave' })
  const overRows = await A.client.from('approval').select('action, note').eq('revision_id', over.data.id)
  const overAudit = await service.from('audit_event').select('action, detail').eq('org_id', orgId).eq('target_id', 'REV-OVR')
  check('With a reason it publishes, signs each step with it and logs it', withReason.data === 'published'
    && overRows.data?.every((x) => x.action === 'approved' && /^Admin override by .+: B is on leave$/.test(x.note))
    && overAudit.data?.some((x) => x.action === 'revision.override' && x.detail?.reason === 'B is on leave'), JSON.stringify({ withReason, overRows, overAudit }))

  // ── Library document control ───────────────────────────────────────────────────────────
  const editTitle = await A.client.from('document').update({ title: 'Renamed' }).eq('id', doc.data.id).select('id')
  check('Browsers cannot edit document properties directly (the server audits them)', !!editTitle.error || editTitle.data?.length === 0, JSON.stringify(editTitle))
  const renumber = await service.from('document').update({ number: 'GEN-999' }).eq('id', doc.data.id).select('number').single()
  check('A document number never changes, not even from the server', renumber.data?.number === 'GEN-001', JSON.stringify(renumber))
  const editSection = await A.client.from('document_section').update({ body: 'tampered' }).eq('document_id', doc.data.id).select('id')
  check('Browsers cannot edit published sections directly', !!editSection.error || editSection.data?.length === 0, JSON.stringify(editSection))
  const forgedVersion = await A.client.from('document_version').insert({ org_id: orgId, document_id: doc.data.id, version: 99, markdown: 'x' }).select('id')
  check('Browsers cannot add versions', !!forgedVersion.error, JSON.stringify(forgedVersion))

  // Departments: admins add them; only the name can change
  const bDept = await B.client.from('department').insert({ org_id: orgId, name: 'Approver dept', code: 'APR' }).select('id')
  check('An approver cannot add departments', !!bDept.error || bDept.data?.length === 0, JSON.stringify(bDept))
  const dept = await A.client.from('department').insert({ org_id: orgId, name: 'Support', code: 'SUP' }).select('id, next_number').single()
  check('An admin adds a department', !dept.error && dept.data?.next_number === 1, JSON.stringify(dept))
  const recode = await A.client.from('department').update({ code: 'CS' }).eq('id', dept.data.id).select('id')
  check('A department code cannot change', !!recode.error || recode.data?.length === 0, JSON.stringify(recode))
  // A document moved here keeps its number; a new department reusing a code skips numbers in use
  const moved = await service.from('document').insert({ org_id: orgId, title: 'Moved', created_by: A.id, department_id: dept.data.id, status: 'draft', current_version: 0 }).select('id, number').single()
  check('Documents are numbered per department', moved.data?.number === 'SUP-001', JSON.stringify(moved))

  // What viewers see: published documents only
  const draftDoc = await service.from('document').insert({ org_id: orgId, title: 'Draft doc', created_by: A.id, status: 'draft', current_version: 0 }).select('id').single()
  const retain = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10)
  const archivedDoc = await service.from('document').insert({ org_id: orgId, title: 'Archived doc', created_by: A.id, status: 'archived', archived_at: new Date().toISOString(), archived_by: A.id, archive_reason: 'Replaced', retain_until: retain }).select('id').single()
  const approverSees = await B.client.from('document').select('id').eq('org_id', orgId)
  check('Approvers see drafts and the archive too', approverSees.data?.length === 4, JSON.stringify(approverSees))
  await A.client.from('org_member').update({ role: 'viewer' }).eq('org_id', orgId).eq('user_id', B.id)
  const viewerSees = await B.client.from('document').select('id, status').eq('org_id', orgId)
  check('Viewers see only published documents', viewerSees.data?.length === 1 && viewerSees.data[0].status === 'published', JSON.stringify(viewerSees))
  await A.client.from('org_member').update({ role: 'approver' }).eq('org_id', orgId).eq('user_id', B.id)

  // Retention: published and archived documents can't be deleted early
  const delPublished = await service.from('document').delete().eq('id', doc.data.id).select('id')
  check('A published document cannot be deleted (archive it first)', !!delPublished.error, JSON.stringify(delPublished))
  const delArchived = await service.from('document').delete().eq('id', archivedDoc.data.id).select('id')
  check('An archived document cannot be deleted before its retention date', !!delArchived.error, JSON.stringify(delArchived))
  const delDraft = await service.from('document').delete().eq('id', draftDoc.data.id).select('id')
  check('A never-published draft can be deleted', !delDraft.error && delDraft.data?.length === 1, JSON.stringify(delDraft))

  // Reviews and read receipts are written by the server, signed with the member's name
  const forgedAck = await B.client.from('document_acknowledgment').insert({ org_id: orgId, document_id: doc.data.id, version: 1, user_id: A.id, signed_name: 'A' }).select('id')
  check('Browsers cannot record read receipts (or forge someone else’s)', !!forgedAck.error, JSON.stringify(forgedAck))
  const forgedReview = await A.client.from('document_review').insert({ org_id: orgId, document_id: doc.data.id, version: 1, outcome: 'current', signed_name: 'A' }).select('id')
  check('Browsers cannot record periodic reviews', !!forgedReview.error, JSON.stringify(forgedReview))

  // Signatures: each approval records the signer's printed name and what it means
  const signed = await service.from('approval').select('stage, action, signed_name, meaning').eq('revision_id', rev.data.id).order('stage')
  check('Approvals are signed with the name and meaning (review, then approval)', signed.data?.length === 2 && signed.data[0].signed_name === 'Check B' && signed.data[0].meaning === 'review' && signed.data[1].signed_name === 'Check A' && signed.data[1].meaning === 'approval', JSON.stringify(signed))

  // Whole-document drafts: edited only through the server, published with section ids kept
  const cur = await service.from('document').select('current_version').eq('id', doc.data.id).single()
  const curBody = (await service.from('document_section').select('body').eq('id', sec.data.id).single()).data.body
  const whole = await service.from('revision').insert({
    org_id: orgId, ref: 'REV-5', kind: 'document', status: 'pending', title: 'New version', document_id: doc.data.id, section_id: null, base_version: cur.data.current_version,
    before: `## 1 Refunds\n\n${curBody}`, after: '## 1 Refunds\n\nRefunds within 10 days.\n\n## 2 Exchanges\n\nExchanges within 60 days.',
    sections: [{ number: '1', heading: 'Refunds', depth: 2, body: 'Refunds within 10 days.' }, { number: '2', heading: 'Exchanges', depth: 2, body: 'Exchanges within 60 days.' }],
    proposed_by: B.id,
  }).select('id').single()
  check('The server opens a whole-document draft', !whole.error, JSON.stringify(whole.error))
  const tamper = await A.client.from('revision').update({ after: 'tampered' }).eq('id', whole.data.id).select('id')
  check('Browsers cannot rewrite a whole-document draft (only the editor’s server route can)', !!tamper.error || tamper.data?.length === 0, JSON.stringify(tamper))
  const secondDraft = await service.from('revision').insert({ org_id: orgId, ref: 'REV-6', kind: 'document', status: 'draft', title: '', document_id: doc.data.id, section_id: null, base_version: cur.data.current_version, before: '', after: 'x', sections: [] }).select('id')
  check('Only one whole-document draft is open per document', !!secondDraft.error, JSON.stringify(secondDraft))
  await service.from('approval').insert({ org_id: orgId, revision_id: whole.data.id, stage: 1, stage_label: 'Owner', mode: 'all', approver_user_id: A.id })
  const wholeOk = await A.client.rpc('act_on_revision', { p_revision: whole.data.id, p_action: 'approve' })
  check('Approving a whole-document draft publishes it', wholeOk.data === 'published', JSON.stringify(wholeOk))
  const afterWhole = await service.from('document').select('current_version, status, next_review_on, document_section(id, heading, body)').eq('id', doc.data.id).single()
  const kept = afterWhole.data?.document_section.find((x) => x.heading === 'Refunds')
  check('Sections keep their id when the heading survives; new ones are added',
    kept?.id === sec.data.id && kept.body === 'Refunds within 10 days.' && afterWhole.data.document_section.some((x) => x.heading === 'Exchanges') && afterWhole.data.current_version === cur.data.current_version + 1,
    JSON.stringify(afterWhole))
  check('Publishing schedules the next review', !!afterWhole.data?.next_review_on, JSON.stringify(afterWhole.data?.next_review_on))
  const wholeSigned = await service.from('approval').select('signed_name, meaning').eq('revision_id', whole.data.id).single()
  check('A single-step approval is signed as the approval', wholeSigned.data?.signed_name === 'Check A' && wholeSigned.data?.meaning === 'approval', JSON.stringify(wholeSigned))

  // A change request across documents: nothing publishes until every change is approved, then all do
  const cur1 = await service.from('document').select('current_version, document_section(id, body)').eq('id', doc.data.id).single()
  const doc2 = await service.from('document').insert({ org_id: orgId, title: 'Check runbook', created_by: A.id, owner_user_id: A.id }).select('id, current_version').single()
  const sec2 = await service.from('document_section').insert({ org_id: orgId, document_id: doc2.data.id, ordinal: 0, number: '1', heading: 'Shipping', body: 'Ship by 2pm.' }).select('id').single()
  const s1 = cur1.data.document_section.find((x) => x.id === sec.data.id)
  const forgedSet = await A.client.from('change_set').insert({ org_id: orgId, ref: 'CR-0', title: 'Forged set' }).select('id')
  check('Browsers cannot create change requests across documents', !!forgedSet.error, JSON.stringify(forgedSet))
  const makeSet = async (ref) => {
    const set = await service.from('change_set').insert({ org_id: orgId, ref, title: 'Damaged items', effective_on: '2030-01-05', created_by: A.id }).select('id').single()
    const revs = await service.from('revision').insert([
      { org_id: orgId, ref: `${ref}-a`, title: 'Damaged items', document_id: doc.data.id, section_id: sec.data.id, base_version: cur1.data.current_version, before: s1.body, after: `${s1.body} Damaged items are replaced first.`, change_set_id: set.data.id, effective_on: '2030-01-05' },
      { org_id: orgId, ref: `${ref}-b`, title: 'Damaged items', document_id: doc2.data.id, section_id: sec2.data.id, base_version: doc2.data.current_version, before: 'Ship by 2pm.', after: 'Ship by 2pm. Replacements ship the same day.', change_set_id: set.data.id, effective_on: '2030-01-05' },
    ]).select('id, ref')
    await service.from('approval').insert([
      { org_id: orgId, revision_id: revs.data[0].id, stage: 1, mode: 'all', approver_user_id: B.id },
      { org_id: orgId, revision_id: revs.data[1].id, stage: 1, mode: 'all', approver_user_id: A.id },
    ])
    return { set: set.data, a: revs.data.find((r) => r.ref.endsWith('-a')), b: revs.data.find((r) => r.ref.endsWith('-b')) }
  }
  const one = await makeSet('CR-1')
  const firstOk = await A.client.rpc('act_on_revision', { p_revision: one.b.id, p_action: 'approve' })
  const notYet = await service.from('document').select('current_version').eq('id', doc2.data.id).single()
  check('Approving one change in a request holds it until the rest are approved', firstOk.data === 'approved' && notYet.data.current_version === doc2.data.current_version, JSON.stringify({ firstOk, notYet }))
  const lastOk = await B.client.rpc('act_on_revision', { p_revision: one.a.id, p_action: 'approve' })
  const both = await service.from('revision').select('status, published_version').eq('change_set_id', one.set.id)
  const setNow = await service.from('change_set').select('status, closed_at').eq('id', one.set.id).single()
  check('The last approval publishes every document in the request together', lastOk.data === 'published' && both.data.every((r) => r.status === 'published' && r.published_version) && setNow.data.status === 'published', JSON.stringify({ lastOk, both, setNow }))
  const versions = await service.from('document_version').select('effective_on, revision_id').in('revision_id', [one.a.id, one.b.id])
  check('Both new versions take effect on the request’s date', versions.data?.length === 2 && versions.data.every((v) => v.effective_on === '2030-01-05'), JSON.stringify(versions))
  const setClocks = await service.from('revision').select('document(next_review_on, review_interval_months)').eq('change_set_id', one.set.id)
  check('Publishing a change request restarts each document’s review clock from that date', setClocks.data?.length === 2 && setClocks.data.every((r) => r.document.next_review_on === addMonths('2030-01-05', r.document.review_interval_months)), JSON.stringify(setClocks.data))

  const cur2 = await service.from('document').select('current_version, document_section(id, body)').eq('id', doc.data.id).single()
  const s1b = cur2.data.document_section.find((x) => x.id === sec.data.id)
  const doc2now = await service.from('document').select('current_version').eq('id', doc2.data.id).single()
  const two = await service.from('change_set').insert({ org_id: orgId, ref: 'CR-2', title: 'Rejected together', created_by: A.id }).select('id').single()
  const tRevs = await service.from('revision').insert([
    { org_id: orgId, ref: 'CR-2-a', title: 'x', document_id: doc.data.id, section_id: sec.data.id, base_version: cur2.data.current_version, before: s1b.body, after: `${s1b.body} More.`, change_set_id: two.data.id },
    { org_id: orgId, ref: 'CR-2-b', title: 'x', document_id: doc2.data.id, section_id: sec2.data.id, base_version: doc2now.data.current_version, before: 'Ship by 2pm. Replacements ship the same day.', after: 'Ship by 3pm.', change_set_id: two.data.id },
  ]).select('id, ref')
  await service.from('approval').insert(tRevs.data.map((r) => ({ org_id: orgId, revision_id: r.id, stage: 1, mode: 'all', approver_user_id: A.id })))
  await A.client.rpc('act_on_revision', { p_revision: tRevs.data[0].id, p_action: 'approve' })
  const rej = await A.client.rpc('act_on_revision', { p_revision: tRevs.data[1].id, p_action: 'reject' })
  const rejected = await service.from('revision').select('status').eq('change_set_id', two.data.id)
  const twoNow = await service.from('change_set').select('status').eq('id', two.data.id).single()
  check('Rejecting one change rejects the whole request, including changes already approved', rej.data === 'rejected' && rejected.data.every((r) => r.status === 'rejected') && twoNow.data.status === 'rejected', JSON.stringify({ rej, rejected, twoNow }))

  const audit = await A.client.from('audit_event').select('action').eq('org_id', orgId)
  check('Every step is in the audit log', ['organization.created', 'member.joined', 'revision.request_changes', 'revision.approved', 'revision.published', 'revision.stale', 'change_set.published'].every((a) => audit.data?.some((e) => e.action === a)), JSON.stringify(audit.data?.map((e) => e.action)))
  const forgeAudit = await B.client.from('audit_event').insert({ org_id: orgId, action: 'fake', actor_user_id: A.id }).select()
  check('Nobody writes audit entries as someone else', !!forgeAudit.error, JSON.stringify(forgeAudit))
  const editAudit = await A.client.from('audit_event').update({ action: 'edited' }).eq('org_id', orgId).select()
  check('Audit history cannot be edited', !!editAudit.error || editAudit.data?.length === 0, JSON.stringify(editAudit))
  const secrets = await A.client.from('integration_credential').select('*')
  check('OAuth credentials are unreachable from the browser, even for owners', secrets.error?.code === '42501', JSON.stringify(secrets))
  const addIntegration = await A.client.from('integration').insert({ org_id: orgId, provider: 'slack', status: 'connected' }).select('id')
  check('Browsers cannot connect an integration directly, even as owner', !!addIntegration.error, JSON.stringify(addIntegration))
  const editChannels = await A.client.from('monitored_channel').update({ enabled: true }).eq('org_id', orgId).select('id')
  check('Nor turn channels on or off directly', !!editChannels.error || (editChannels.data?.length ?? 0) === 0, JSON.stringify(editChannels))
} catch (e) {
  failures++
  console.error('ERROR', e)
} finally {
  if (orgId) {
    const del = await service.from('organization').delete().eq('id', orgId).select('id')
    console.log(del.error ? `cleanup org failed: ${JSON.stringify(del.error)}` : 'cleanup: organization deleted')
  }
  for (const u of users) {
    const { error } = await admin.deleteUser({ userId: u.id })
    console.log(error ? `cleanup user failed: ${error.code}` : `cleanup: deleted ${u.email}`)
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll access checks passed')
  process.exit(failures ? 1 : 0)
}
