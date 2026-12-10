// Checks members' titles and teams, renaming yourself and changing your password, through the
// app's real server routes, in a throwaway workspace with throwaway people (deleted at the end):
//
//   node scripts/check-members.mjs
//
// Local only. Needs the local stack and the dev server running.
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

const local = JSON.parse(readFileSync(new URL('../amplify.local.json', import.meta.url), 'utf8')).local
const url = process.env.AMPLIFY_BACKEND_URL ?? local.endpoint
const app = process.env.APP_URL ?? `http://localhost:${local.frontend_port ?? 3000}`
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(app)) throw new Error('Refusing to run against a non-local stack')
const KEY = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? 'hpk_v1.local'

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
const users = createServerAdmin({ baseUrl: `${url.replace(/\/+$/, '')}/auth` })
const tag = randomBytes(4).toString('hex')
const password = `check-${randomBytes(8).toString('hex')}`
const people = {}
let orgId = null

async function person(key, name) {
  const email = `members-check-${tag}-${key}@example.com`
  const created = must(await users.createUser({ email, password, name }), `create ${key}`)
  const client = createClient(url, KEY)
  must(await client.auth.signIn.email({ email, password }), `sign in ${key}`)
  const token = (await client.auth.getSession()).data?.session?.access_token
  people[key] = { id: created.user?.id ?? created.id, email, name, client, token }
  return people[key]
}
const call = async (who, path, body) => {
  const res = await fetch(`${app}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${who.token}` }, body: JSON.stringify(body) })
  return { status: res.status, data: await res.json().catch(() => null) }
}
const row = async (userId) => must(await db.from('org_member').select('display_name, title, team, role').eq('org_id', orgId).eq('user_id', userId).single(), 'member row')
const setProfile = (who, target, title, team) => call(who, `/api/members/${encodeURIComponent(target.id)}`, { orgId, title, team })

try {
  const owner = await person('owner', 'Olive Owner')
  const adm = await person('admin', 'Adam Admin')
  const appr = await person('approver', 'Ava Approver')
  orgId = must(await owner.client.rpc('create_organization', { org_name: `Members check ${tag}` }), 'create workspace')
  must(await db.from('org_member').insert([
    { org_id: orgId, user_id: adm.id, role: 'admin', display_name: adm.name, email: adm.email, title: '', team: '' },
    { org_id: orgId, user_id: appr.id, role: 'approver', display_name: appr.name, email: appr.email, title: 'Analyst', team: 'Operations' },
  ]), 'add members')
  must(await db.from('department').insert([{ org_id: orgId, name: 'Operations', code: 'OPS', created_by: owner.id }, { org_id: orgId, name: 'Finance', code: 'FIN', created_by: owner.id }]), 'departments')

  // ── who may set titles and teams ──────────────────────────────────────────────────────────
  const refused = await setProfile(appr, owner, 'Boss', '')
  check('A member who isn’t an owner or admin can’t set anyone’s title or team', refused.status === 403, refused)
  const selfApprover = await setProfile(appr, appr, 'Chief Everything', 'Finance')
  check('…not even their own (rules can name titles and teams)', selfApprover.status === 403 && (await row(appr.id)).title === 'Analyst', selfApprover)
  const direct = await appr.client.from('org_member').update({ title: 'Chief Everything' }).eq('org_id', orgId).eq('user_id', appr.id).select('user_id')
  check('…and not through the Data API either', (direct.data ?? []).length === 0 && (await row(appr.id)).title === 'Analyst', direct)

  const set = await setProfile(adm, appr, '  Finance   Analyst ', 'finance')
  const after = await row(appr.id)
  check('An admin sets another member’s title and team; the team takes the department’s spelling', set.status === 200 && after.title === 'Finance Analyst' && after.team === 'Finance', { set, after })
  const audit = must(await db.from('audit_event').select('detail, actor_user_id').eq('org_id', orgId).eq('action', 'member.updated').eq('target_id', appr.id), 'audit')
  check('The change is in the workspace history, before and after', audit.length === 1 && audit[0].actor_user_id === adm.id
    && JSON.stringify(audit[0].detail.title) === JSON.stringify(['Analyst', 'Finance Analyst']) && JSON.stringify(audit[0].detail.team) === JSON.stringify(['Operations', 'Finance']), audit)

  const own = await setProfile(adm, adm, 'Office Manager', 'Operations')
  check('An admin sets their own title and team', own.status === 200 && (await row(adm.id)).title === 'Office Manager', own)
  const ownerSet = await setProfile(owner, owner, 'Founder', 'Operations')
  check('The owner sets their own title and team', ownerSet.status === 200 && (await row(owner.id)).team === 'Operations', ownerSet)
  const roleKept = await row(owner.id)
  check('…and stays the owner', roleKept.role === 'owner', roleKept)

  const notDept = await setProfile(adm, appr, 'Finance Analyst', 'Marketing')
  check('A team must be one of the workspace’s departments', notDept.status === 400 && (await row(appr.id)).team === 'Finance', notDept)
  must(await db.from('org_member').update({ team: 'Legacy Team' }).eq('org_id', orgId).eq('user_id', appr.id), 'legacy team')
  const keep = await setProfile(adm, appr, 'Senior Analyst', 'Legacy Team')
  check('A team from before departments can be kept while the title changes', keep.status === 200 && (await row(appr.id)).team === 'Legacy Team' && (await row(appr.id)).title === 'Senior Analyst', keep)
  const spread = await setProfile(adm, adm, 'Office Manager', 'Legacy Team')
  check('…but not given to anyone else', spread.status === 400, spread)
  const long = await setProfile(adm, appr, 'x'.repeat(81), '')
  check('A title longer than 80 characters is refused', long.status === 400, long)
  const nobody = await call(adm, '/api/members/not-a-member', { orgId, title: 'X', team: '' })
  check('Someone outside the workspace can’t be edited', nobody.status === 404, nobody)
  const same = await setProfile(adm, appr, 'Senior Analyst', 'Legacy Team')
  check('Saving with nothing changed writes nothing', same.status === 200 && same.data?.changed === false, same)

  // ── a new team re-checks open decisions ───────────────────────────────────────────────────
  must(await db.from('decision_authority').upsert({ org_id: orgId, rules: [
    { id: 'finance-team', who: { people: [], titles: [], teams: ['Finance'], roles: [] }, scope: { teams: ['Finance'], changeTypes: [] } },
  ], updated_by: owner.id }, { onConflict: 'org_id' }), 'authority rules')
  const conv = must(await db.from('conversation').insert({ org_id: orgId, source: 'slack' }).select('id').single(), 'conversation')
  const dec = must(await db.from('decision').insert({
    org_id: orgId, ref: 'DEC-1001', conversation_id: conv.id, summary: 'Expense reports are due by the 5th', confidence: 0.9, kind: 'decision', status: 'detected',
    impacted_teams: ['Finance'], change_type: 'policy', decided_by_user_id: appr.id, decided_by_name: appr.name, authority: 'unauthorized', authority_reason: 'No rule',
  }).select('id').single(), 'decision')
  const moved = await setProfile(adm, appr, 'Senior Analyst', 'Finance')
  const rechecked = must(await db.from('decision').select('authority, authority_reason').eq('id', dec.id).single(), 'decision after')
  check('Moving someone into a team a rule names re-checks their open decisions', moved.status === 200 && moved.data?.decisionsChanged === 1 && rechecked.authority === 'authorized', { moved: moved.data, rechecked })

  // ── renaming a department renames its team everywhere ─────────────────────────────────────
  const depId = async (name) => must(await db.from('department').select('id').eq('org_id', orgId).eq('name', name).single(), `department ${name}`).id
  const financeId = await depId('Finance')
  must(await db.from('decision_authority').update({ rules: [
    { id: 'finance-team', who: { people: [], titles: [], teams: ['Finance'], roles: [] }, scope: { teams: ['finance ', 'Operations'], changeTypes: [] } },
    { id: 'ops-only', who: { people: [], titles: ['Office Manager'], teams: [], roles: [] }, scope: { teams: ['Operations'], changeTypes: [] } },
  ] }).eq('org_id', orgId), 'authority rules for rename')
  const POLICY = {
    version: 2,
    rules: [{ id: 'r1', name: 'Finance changes', match: 'all', steps: [{ id: 's1', label: 'Finance review', mode: 'all', approvers: ['owner:document'] }],
      conditions: [{ id: 'c1', field: 'team', values: ['Finance', 'Operations'] }, { id: 'c2', field: 'keyword', values: ['Finance'] }] }],
    fallback: [{ id: 'f1', label: 'Owner', mode: 'all', approvers: ['owner:document'] }],
    settings: {},
  }
  must(await db.from('approval_workflow').update({ graph: POLICY }).eq('org_id', orgId).is('document_id', null), 'approval rules for rename')
  const dec2 = must(await db.from('decision').insert({
    org_id: orgId, ref: 'DEC-1002', conversation_id: conv.id, summary: 'Treasury owns card limits', confidence: 0.9, kind: 'decision', status: 'approved',
    impacted_teams: ['Finance', 'Treasury'], change_type: 'policy', authority: 'authorized', authority_reason: 'ok',
  }).select('id').single(), 'second decision')
  must(await db.from('org_member').update({ team: 'FINANCE' }).eq('org_id', orgId).eq('user_id', owner.id), 'owner in finance (other spelling)')

  const notAdmin = await call(appr, `/api/departments/${financeId}/rename`, { orgId, name: 'Treasury' })
  check('Only owners and admins can rename a department', notAdmin.status === 403, notAdmin)
  const direct2 = await adm.client.from('department').update({ name: 'Sneaky' }).eq('id', financeId).select('id')
  check('…and only through Sopee’s server, so nothing is left on the old name', (direct2.data ?? []).length === 0 && !!(await db.from('department').select('id').eq('id', financeId).eq('name', 'Finance').maybeSingle()).data, direct2)

  const renamed2 = await call(adm, `/api/departments/${financeId}/rename`, { orgId, name: '  Treasury ' })
  check('An admin renames Finance to Treasury', renamed2.status === 200 && renamed2.data?.changed === true, renamed2)
  const teamsNow = must(await db.from('org_member').select('user_id, team').eq('org_id', orgId), 'teams after rename')
  check('Members on the team move with it, however the name was spelled', teamsNow.find((m) => m.user_id === appr.id)?.team === 'Treasury' && teamsNow.find((m) => m.user_id === owner.id)?.team === 'Treasury'
    && teamsNow.find((m) => m.user_id === adm.id)?.team === 'Operations', teamsNow)
  const decs = must(await db.from('decision').select('id, impacted_teams, authority, authority_reason').in('id', [dec.id, dec2.id]), 'decisions after rename')
  const d1 = decs.find((d) => d.id === dec.id), d2 = decs.find((d) => d.id === dec2.id)
  check('Decisions’ affected teams use the new name, without listing a team twice', JSON.stringify(d1.impacted_teams) === '["Treasury"]' && JSON.stringify(d2.impacted_teams) === '["Treasury"]', decs)
  const rulesNow = must(await db.from('decision_authority').select('rules').eq('org_id', orgId).single(), 'rules after rename').rules
  check('Decision authority rules use the new name, in who and in scope', JSON.stringify(rulesNow[0].who.teams) === '["Treasury"]' && JSON.stringify(rulesNow[0].scope.teams) === '["Treasury","Operations"]'
    && JSON.stringify(rulesNow[1].scope.teams) === '["Operations"]', rulesNow)
  check('…so the open decision is still within their authority, and says so with the new name', d1.authority === 'authorized' && /Treasury/.test(d1.authority_reason) && !/Finance/.test(d1.authority_reason), d1)
  const policyNow = must(await db.from('approval_workflow').select('graph').eq('org_id', orgId).is('document_id', null).single(), 'policy after rename').graph
  const conds = policyNow.rules[0].conditions
  check('Approval rules’ “team affected” conditions use the new name', JSON.stringify(conds[0].values) === '["Treasury","Operations"]', conds)
  check('…but a keyword that happens to be the old name, and the rule’s own name, stay as written', JSON.stringify(conds[1].values) === '["Finance"]' && policyNow.rules[0].name === 'Finance changes', policyNow.rules[0])
  const renameAudit2 = must(await db.from('audit_event').select('detail').eq('org_id', orgId).eq('action', 'department.renamed'), 'rename audit')
  check('The rename is in the workspace history with the old name and what it updated', renameAudit2.length === 1 && renameAudit2[0].detail.text === 'Finance → Treasury'
    && renameAudit2[0].detail.members === 2 && renameAudit2[0].detail.authority_rules === 1 && renameAudit2[0].detail.approval_rules === 1, renameAudit2)
  const clash = await call(adm, `/api/departments/${financeId}/rename`, { orgId, name: 'operations' })
  check('A department can’t take another department’s name', clash.status === 409 && (await db.from('department').select('name').eq('id', financeId).single()).data?.name === 'Treasury', clash)

  // Approval rules saved in the earlier canvas format
  must(await db.from('approval_workflow').update({ graph: { nodes: [
    { id: 'start', type: 'trigger' },
    { id: 'n1', type: 'condition', data: { field: 'team', value: 'Operations' } },
    { id: 'n2', type: 'condition', data: { field: 'keyword', value: 'Operations' } },
    { id: 'n3', type: 'condition', data: { value: 'operations' } },
  ], edges: [] } }).eq('org_id', orgId).is('document_id', null), 'old-format rules')
  const opsRename = await call(adm, `/api/departments/${await depId('Operations')}/rename`, { orgId, name: 'Ops' })
  const nodes = must(await db.from('approval_workflow').select('graph').eq('org_id', orgId).is('document_id', null).single(), 'old format after').graph.nodes
  check('Rules in the earlier format are renamed too, keywords left alone', opsRename.status === 200 && nodes[1].data.value === 'Ops' && nodes[2].data.value === 'Operations' && nodes[3].data.value === 'Ops', { opsRename, nodes })

  // ── your own name ─────────────────────────────────────────────────────────────────────────
  const renamed = await call(appr, '/api/account/name', { orgId, name: '  Ava   Q. Approver ' })
  const account = must(await users.getUser({ id: appr.id }), 'account')
  check('Renaming yourself changes your account name and your name in the workspace', renamed.status === 200 && (await row(appr.id)).display_name === 'Ava Q. Approver' && (account.user ?? account).name === 'Ava Q. Approver', { renamed, account })
  const renameAudit = must(await db.from('audit_event').select('detail').eq('org_id', orgId).eq('action', 'member.renamed').eq('target_id', appr.id), 'rename audit')
  check('…and the workspace history says what it was', renameAudit.length === 1 && renameAudit[0].detail.name?.[0] === 'Ava Approver', renameAudit)
  const blank = await call(appr, '/api/account/name', { orgId, name: '   ' })
  check('An empty name is refused', blank.status === 400, blank)
  const others = await row(adm.id)
  check('Renaming yourself leaves everyone else alone', others.display_name === adm.name, others)

  // ── your password ─────────────────────────────────────────────────────────────────────────
  const wrong = await appr.client.auth.changePassword({ currentPassword: 'not-it-at-all', newPassword: 'a-new-password-1' })
  check('A wrong current password is refused, with the code the app explains', wrong.error?.code === 'INVALID_PASSWORD', wrong.error)
  const short = await appr.client.auth.changePassword({ currentPassword: password, newPassword: 'short' })
  check('A new password under 8 characters is refused', short.error?.code === 'PASSWORD_TOO_SHORT', short.error)
  const changed = await appr.client.auth.changePassword({ currentPassword: password, newPassword: 'a-new-password-1', revokeOtherSessions: true })
  const fresh = createClient(url, KEY)
  const withNew = await fresh.auth.signIn.email({ email: appr.email, password: 'a-new-password-1' })
  const withOld = await createClient(url, KEY).auth.signIn.email({ email: appr.email, password })
  check('Changing your password works: the new one signs in, the old one doesn’t', !changed.error && !withNew.error && !!withOld.error, { changed: changed.error, withNew: withNew.error, withOld: withOld.error?.code })
} finally {
  if (orgId) await db.from('organization').delete().eq('id', orgId)
  for (const p of Object.values(people)) {
    const { error } = await users.deleteUser({ userId: p.id })
    if (error) console.warn(`cleanup: could not delete ${p.email}: ${error.code ?? error.message}`)
  }
}

console.log(failures ? `\n${failures} failed` : '\nAll member checks pass')
process.exit(failures ? 1 : 0)
