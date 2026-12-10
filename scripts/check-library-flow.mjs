// Walks a document through the Library's whole life using the app's real server routes:
// create from a template, edit the draft, send it, approve it, export it (PDF, Word, Markdown),
// read receipts, periodic review, a second version, the control report, archive and restore.
//   node scripts/check-library-flow.mjs      (local stack and dev server must be running)
// Creates two throwaway users and one organization, then deletes them all.
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

const local = JSON.parse(readFileSync(new URL('../amplify.local.json', import.meta.url), 'utf8')).local
const url = process.env.AMPLIFY_BACKEND_URL ?? local.endpoint
const app = process.env.APP_URL ?? `http://localhost:${local.frontend_port ?? 3000}`
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? 'hpk_v1.local'
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(app)) throw new Error('Refusing to run against a non-local stack')

const admin = createServerAdmin({ baseUrl: `${url}/auth` })
const service = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
const tag = randomBytes(4).toString('hex')
const users = []
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  if (!ok) failures++
}

async function makeUser(label) {
  const email = `sopee-flow-${tag}-${label}@example.com`
  const password = randomBytes(18).toString('base64url')
  const { data, error } = await admin.createUser({ email, password, name: `Flow ${label.toUpperCase()}`, data: { emailVerified: true } })
  if (error) throw new Error(`createUser ${label}: ${error.code ?? error.message}`)
  users.push(data.user ?? data)
  const client = createClient(url, key)
  const signIn = await client.auth.signIn.email({ email, password })
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.code ?? signIn.error.message}`)
  const token = async () => (await client.auth.getSession()).data?.session?.access_token
  /** Calls a server route as this user: POST with a body, GET without. Returns { status, body, headers }. */
  const call = async (path, body) => {
    const res = await fetch(`${app}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${await token()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const type = res.headers.get('content-type') ?? ''
    const out = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer())
    return { status: res.status, body: out, headers: res.headers }
  }
  return { client, email, id: (data.user ?? data).id, call }
}

let orgId
try {
  const A = await makeUser('a')
  const B = await makeUser('b')
  orgId = (await A.client.rpc('create_organization', { org_name: `Flow org ${tag}` })).data
  const inv = await A.client.from('invitation').insert({ org_id: orgId, email: B.email, role: 'approver' }).select('token').single()
  await B.client.rpc('accept_invitation', { invite_token: inv.data.token })
  const dept = await A.client.from('department').insert({ org_id: orgId, name: 'Customer Support', code: 'CS' }).select('id').single()

  // 1. Create from the SOP template: a numbered draft, owned by B
  const template = (await import('../shared/library.ts')).TEMPLATES.find((t) => t.id === 'sop')
  const created = await A.call('/api/documents', { orgId, title: 'Refund procedure', docType: 'sop', departmentId: dept.data.id, ownerId: B.id, reviewIntervalMonths: 12, requiresAcknowledgment: true, markdown: template.markdown, origin: 'sop' })
  check('Creates a numbered draft from a template', created.status === 200 && created.body.number === 'CS-001' && /^REV-/.test(created.body.ref), created.body)
  const docId = created.body.id
  const viewerCanSee = await B.client.from('document').select('id').eq('id', docId)
  check('Members who can edit see the new draft', viewerCanSee.data?.length === 1, viewerCanSee)

  // 2. The template's guidance blocks sending until it's replaced
  const early = await A.call(`/api/documents/${docId}/draft/submit`, { orgId })
  check('Cannot send while template guidance remains', early.status === 400 && /template guidance/i.test(early.body.statusMessage), early.body)
  const markdown = [
    '## 1. Purpose', 'How support agents handle refund requests.',
    '## 2. Scope', 'Every refund request from a customer, in any channel.',
    '## 3. Responsibilities', '| Role | Does |\n| --- | --- |\n| Agent | Checks eligibility |\n| Team lead | Approves over $250 |',
    '## 4. Procedure', '1. Confirm the order.\n2. Check it is within 30 days.\n3. Refund to the original payment method.',
    '## 5. Records', '- [ ] Note the refund on the ticket',
  ].join('\n\n')
  const saved = await A.call(`/api/documents/${docId}/draft/save`, { orgId, markdown, title: '', rationale: 'Written down for the first time', changeType: 'procedure', effectiveOn: null })
  check('Autosave stores the draft and counts its sections', saved.status === 200 && saved.body.sections === 5 && saved.body.status === 'draft', saved.body)

  // 3. Send: routed to the owner (B); A can't approve its own change
  const sent = await A.call(`/api/documents/${docId}/draft/submit`, { orgId })
  check('Sends the first version for approval', sent.status === 200 && sent.body.stages?.length >= 1, sent.body)
  const rev = await service.from('revision').select('id, status, proposed_by, approval(approver_user_id, stage)').eq('ref', sent.body.ref).eq('org_id', orgId).single()
  check('It waits on the document owner', rev.data?.status === 'pending' && rev.data.approval.some((a) => a.approver_user_id === B.id), rev.data)
  const approved = await B.client.rpc('act_on_revision', { p_revision: rev.data.id, p_action: 'approve' })
  check('The owner approves and it publishes', approved.data === 'published', approved)
  const doc1 = await service.from('document').select('status, current_version, next_review_on, document_section(id, heading)').eq('id', docId).single()
  check('Published as version 1 with its sections and a review date', doc1.data?.status === 'published' && doc1.data.current_version === 1 && doc1.data.document_section.length === 5 && !!doc1.data.next_review_on, doc1.data)
  const signature = await service.from('approval').select('signed_name, meaning').eq('revision_id', rev.data.id).single()
  check('The approval is signed with the owner’s name and means approval', signature.data?.signed_name === 'Flow B' && signature.data.meaning === 'approval', signature.data)

  // 4. Controlled exports
  const pdf = await A.call(`/api/documents/${docId}/export?orgId=${orgId}&format=pdf`)
  check('Exports a PDF controlled copy', pdf.status === 200 && pdf.body.subarray(0, 5).toString() === '%PDF-' && /CS-001/.test(pdf.headers.get('content-disposition') ?? ''), pdf.status)
  const docx = await A.call(`/api/documents/${docId}/export?orgId=${orgId}&format=docx`)
  check('Exports a Word document', docx.status === 200 && docx.body.subarray(0, 2).toString() === 'PK', docx.status)
  const md = await A.call(`/api/documents/${docId}/export?orgId=${orgId}&format=md`)
  const mdText = Buffer.isBuffer(md.body) ? md.body.toString() : JSON.stringify(md.body)
  check('Exports Markdown with the control block, signature and uncontrolled notice', md.status === 200 && /CS-001/.test(mdText) && /Flow B/.test(mdText) && /Uncontrolled when printed/i.test(mdText), mdText.slice(0, 300))

  // 5. Read receipts
  const ackWrong = await B.call(`/api/documents/${docId}/acknowledge`, { orgId, version: 99 })
  check('Acknowledging a version that isn’t current is refused', ackWrong.status >= 400, ackWrong.body)
  const ack = await B.call(`/api/documents/${docId}/acknowledge`, { orgId, version: 1 })
  check('B confirms reading version 1', ack.status === 200, ack.body)
  const acks = await service.from('document_acknowledgment').select('signed_name, version').eq('document_id', docId)
  check('The read receipt is signed and kept', acks.data?.length === 1 && acks.data[0].signed_name === 'Flow B', acks.data)

  // 6. Periodic review: owner or admin only; "needs revising" needs a note
  const noNote = await B.call(`/api/documents/${docId}/review`, { orgId, outcome: 'needs_revision' })
  check('“Needs revising” asks what needs revising', noNote.status === 400, noNote.body)
  const reviewed = await B.call(`/api/documents/${docId}/review`, { orgId, outcome: 'current', note: 'Checked against the helpdesk macros' })
  check('The owner confirms it’s still current; the next review moves out a year', reviewed.status === 200 && reviewed.body.nextReviewOn > new Date().toISOString().slice(0, 10), reviewed.body)

  // 7. A second version: whole-document draft, approval reset on edit, section ids kept
  const opened = await A.call(`/api/documents/${docId}/draft`, { orgId })
  check('Opens a new version from the current text', opened.status === 200 && opened.body.created === true, opened.body)
  const again = await A.call(`/api/documents/${docId}/draft`, { orgId })
  check('Opening again returns the same draft', again.body.ref === opened.body.ref && again.body.created === false, again.body)
  const v2 = markdown.replace('Approves over $250', 'Approves over $500').replace('## 5. Records', '## 5. Exceptions\n\nGift cards are never refunded.\n\n## 6. Records')
  await A.call(`/api/documents/${docId}/draft/save`, { orgId, markdown: v2, title: 'Team leads approve refunds over $500', rationale: 'Agreed in the support sync', changeType: 'policy', effectiveOn: null })
  const sent2 = await A.call(`/api/documents/${docId}/draft/submit`, { orgId })
  check('Sends version 2', sent2.status === 200, sent2.body)
  const rev2 = await service.from('revision').select('id').eq('ref', sent2.body.ref).eq('org_id', orgId).single()
  const before = await service.from('document_section').select('id, heading').eq('document_id', docId)
  const ok2 = await B.client.rpc('act_on_revision', { p_revision: rev2.data.id, p_action: 'approve' })
  const after = await service.from('document_section').select('id, heading, body').eq('document_id', docId)
  const keptId = before.data.find((s) => s.heading === 'Responsibilities')?.id
  check('Version 2 publishes, keeps section ids and adds the new section', ok2.data === 'published' && after.data.find((s) => s.heading === 'Responsibilities')?.id === keptId && after.data.some((s) => s.heading === 'Exceptions'), { ok2, after: after.data.map((s) => s.heading) })
  const ackNeededAgain = await service.from('document_acknowledgment').select('version').eq('document_id', docId).eq('version', 2)
  check('Read receipts are per version (none yet for version 2)', ackNeededAgain.data?.length === 0, ackNeededAgain.data)

  // 8. Properties: owner or admin; changes are audited
  const props = await A.call(`/api/documents/${docId}/properties`, { orgId, reviewIntervalMonths: 6, docType: 'policy' })
  check('An admin changes the type and review interval', props.status === 200 && props.body.changed === true, props.body)

  // 9. Control report
  const report = await A.call(`/api/documents/report?orgId=${orgId}`)
  const csv = Buffer.isBuffer(report.body) ? report.body.toString() : ''
  check('The control report lists the document with its signature and read receipts', report.status === 200 && /CS-001/.test(csv) && /Flow B/.test(csv) && /0 of 2/.test(csv), csv.slice(0, 400))

  // 10. Archive and restore; deleting before retention is refused
  const noReason = await A.call(`/api/documents/${docId}/archive`, { orgId, reason: '' })
  check('Archiving needs a reason', noReason.status === 400, noReason.body)
  const archived = await A.call(`/api/documents/${docId}/archive`, { orgId, reason: 'Replaced by the returns policy' })
  check('Archives it with a retention date years out', archived.status === 200 && archived.body.retainUntil > `${new Date().getFullYear() + 5}`, archived.body)
  const editArchived = await A.call(`/api/documents/${docId}/draft`, { orgId })
  check('An archived document can’t be edited', editArchived.status === 409, editArchived.body)
  const del = await A.call(`/api/documents/${docId}/delete`, { orgId })
  check('Deleting before the retention date is refused', del.status === 409, del.body)
  const restored = await A.call(`/api/documents/${docId}/restore`, { orgId })
  const doc3 = await service.from('document').select('status, archived_at, retain_until').eq('id', docId).single()
  check('An admin restores it', restored.status === 200 && doc3.data?.status === 'published' && !doc3.data.archived_at, doc3.data)

  // 11. Discarding a never-published draft deletes it
  const scratch = await A.call('/api/documents', { orgId, title: 'Scratch', docType: 'checklist', markdown: '## 1. Steps\n\n- [ ] One', origin: 'blank' })
  check('A document without a department goes into General', /^GEN-001$/.test(scratch.body.number ?? ''), scratch.body)
  const discarded = await A.call(`/api/documents/${scratch.body.id}/draft/discard`, { orgId })
  check('Discarding its only draft deletes the document', discarded.status === 200 && discarded.body.deletedDocument === true, discarded.body)

  // 12. Deleting a never-published document from its page, even after approvers turned it down
  const published = await A.call(`/api/documents/${docId}/delete`, { orgId })
  check('A published document can’t be deleted (archive it first)', published.status === 409, published.body)
  const turnedDown = await A.call('/api/documents', { orgId, title: 'Turned down', docType: 'checklist', markdown: '## 1. Steps\n\n- [ ] One', origin: 'blank' })
  await service.from('revision').update({ status: 'rejected' }).eq('ref', turnedDown.body.ref)
  const stranger = await B.call(`/api/documents/${turnedDown.body.id}/delete`, { orgId })
  check('Someone who isn’t its owner, its author or an admin can’t delete a draft', stranger.status === 403, stranger.body)
  const deleted = await A.call(`/api/documents/${turnedDown.body.id}/delete`, { orgId })
  const gone = await service.from('document').select('id').eq('id', turnedDown.body.id)
  check('A never-published document with no open draft can still be deleted', deleted.status === 200 && gone.data?.length === 0, { deleted: deleted.body, gone: gone.data })

  const audit = await service.from('audit_event').select('action').eq('org_id', orgId)
  const actions = new Set(audit.data.map((e) => e.action))
  check('Every step is in the audit log', ['document.created', 'revision.proposed', 'revision.published', 'document.exported', 'document.acknowledged', 'document.reviewed', 'document.draft_started', 'document.updated', 'library.report_exported', 'document.archived', 'document.restored', 'document.discarded'].every((a) => actions.has(a)), [...actions])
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
  console.log(failures ? `\n${failures} check(s) failed` : '\nThe whole document lifecycle works')
  process.exit(failures ? 1 : 0)
}
