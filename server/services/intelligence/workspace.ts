import { authorityRulesFrom, canConfirm, checkAuthority, type AuthorityRule, type AuthorityVerdict, type DecisionMaker, type MemberRole } from '#shared/authority'
import type { ChangeType } from '#shared/workflow'
import { needsConfirmation, type AuthorityStatus, type DecisionKind } from '#shared/decisions'

/*
 * What Sopee knows about a workspace when it reads conversations: its members (to credit
 * decisions), its teams (to scope them), its time zone (to resolve "from Monday") and its decision
 * authority rules. Server only: reads with the service role, after the caller has been checked.
 */

export interface DirectoryMember { userId: string; name: string; title: string; team: string; role: MemberRole; email: string }

export interface Directory {
  orgId: string
  orgName: string
  timeZone: string
  members: DirectoryMember[]
  /** Departments and members' teams: the names a decision's scope can use */
  teams: string[]
  rules: AuthorityRule[]
  /** Members' names are unique enough to credit a speaker; ambiguous names match nobody */
  byName: (name: string) => DirectoryMember | null
  byId: (id: string | null | undefined) => DirectoryMember | null
}

const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')

export async function loadDirectory(orgId: string): Promise<Directory> {
  const db = admin()
  const [{ data: org }, { data: people }, { data: departments }, { data: authority }] = await Promise.all([
    db.from('organization').select('name, time_zone').eq('id', orgId).single(),
    db.from('org_member').select('user_id, display_name, title, team, role, email').eq('org_id', orgId),
    db.from('department').select('name').eq('org_id', orgId),
    db.from('decision_authority').select('rules').eq('org_id', orgId).maybeSingle(),
  ])
  const members: DirectoryMember[] = (people ?? []).map((p) => ({
    userId: p.user_id, name: p.display_name || p.email, title: p.title ?? '', team: p.team ?? '', role: p.role as MemberRole, email: p.email ?? '',
  }))
  const names = new Map<string, DirectoryMember | null>()
  for (const m of members) {
    for (const key of [norm(m.name), m.email ? norm(m.email) : '']) {
      if (!key) continue
      names.set(key, names.has(key) ? null : m)
    }
  }
  const teamSet = new Map<string, string>()
  for (const t of [...(departments ?? []).map((d) => d.name), ...members.map((m) => m.team)]) if (t?.trim()) teamSet.set(norm(t), t.trim())
  const ids = new Map(members.map((m) => [m.userId, m]))
  return {
    orgId, orgName: org?.name ?? '', timeZone: org?.time_zone ?? 'UTC', members,
    teams: [...teamSet.values()].sort((a, b) => a.localeCompare(b)),
    rules: authorityRulesFrom(authority?.rules),
    byName: (name) => names.get(norm(name)) ?? null,
    byId: (id) => (id ? ids.get(id) ?? null : null),
  }
}

/** The teams named in a decision, spelled the workspace's way; names it doesn't have are dropped */
export function knownTeams(dir: Directory, teams: string[]): string[] {
  const byKey = new Map(dir.teams.map((t) => [norm(t), t]))
  return [...new Set(teams.map((t) => byKey.get(norm(t))).filter((t): t is string => !!t))]
}

/** The person behind a message: the member it was linked to, else a member with that name */
export function makerFor(dir: Directory, author: { userId?: string | null; name: string; title?: string }): DecisionMaker {
  const m = dir.byId(author.userId) ?? dir.byName(author.name)
  if (!m) return { userId: null, name: author.name, title: author.title ?? '', team: '', role: null }
  return { userId: m.userId, name: m.name, title: m.title || author.title || '', team: m.team, role: m.role }
}

export function verdictFor(dir: Directory, maker: DecisionMaker, teams: string[], changeType: ChangeType | null): AuthorityVerdict {
  return checkAuthority(dir.rules, maker, { teams, changeType })
}

/**
 * Checks every decision still waiting on someone against the authority rules and members as they
 * are now (after the rules, or someone's title or team, changed). Confirmed and dismissed decisions,
 * ones already drafted, and suggestions keep what they have.
 */
export async function recheckOpenDecisions(orgId: string): Promise<{ rechecked: number; changed: number }> {
  const db = admin()
  const dir = await loadDirectory(orgId)
  const { data: open } = await db.from('decision')
    .select('id, ref, kind, impacted_teams, change_type, decided_by_user_id, decided_by_name, decided_by_title, authority, authority_reason')
    .eq('org_id', orgId).in('status', ['detected', 'matched']).is('confirmed_at', null).neq('kind', 'suggestion').neq('authority', 'unchecked')
  // The shared demo's examples keep their result, whatever a visitor does to the rules or members
  const locked = await demoLockedRefs(orgId)
  let changed = 0
  for (const d of (open ?? []).filter((x) => !locked.has(x.ref.toUpperCase()))) {
    const maker = makerFor(dir, { userId: d.decided_by_user_id, name: d.decided_by_name, title: d.decided_by_title })
    const v = checkAuthority(dir.rules, maker, { teams: d.impacted_teams ?? [], changeType: (d.change_type ?? null) as ChangeType | null })
    // Whoever can confirm it now hears about it, once each
    await notifyConfirmers(dir, { id: d.id, kind: d.kind as DecisionKind, authority: v.status, confirmedAt: null, status: 'detected', teams: d.impacted_teams ?? [], changeType: d.change_type })
    if (v.status === d.authority && v.reason === d.authority_reason) continue
    const { error } = await db.from('decision').update({ authority: v.status, authority_reason: v.reason.slice(0, 500) }).eq('id', d.id)
    if (!error) changed++
  }
  return { rechecked: open?.length ?? 0, changed }
}

/**
 * Tells the people the authority rules let confirm a decision that it needs confirming: owners,
 * admins and those the rules allow (canConfirm). The database leaves out the person who made it, as
 * it leaves out whoever causes any notification, and tells each once per decision; nothing happens
 * for one that doesn't need it.
 */
export async function notifyConfirmers(dir: Directory, d: {
  id: string; kind: DecisionKind; authority: AuthorityStatus; confirmedAt: string | null; status: string
  teams: string[]; changeType: string | null
}) {
  if (!needsConfirmation(d)) return
  const scope = { teams: d.teams, changeType: (d.changeType ?? null) as ChangeType | null }
  const people = dir.members
    .filter((m) => canConfirm(dir.rules, makerFor(dir, { userId: m.userId, name: m.name }), scope))
    .map((m) => m.userId)
  if (!people.length) return
  const { error } = await admin().rpc('notify_decision_review', { p_decision: d.id, p_people: people })
  if (error) console.warn('[notifications] decision review not recorded', error.code, error.message)
}

/** Inserts a decision with the next free DEC number, retrying if two inserts race for the same one. */
export async function insertDecision(orgId: string, row: Record<string, unknown>): Promise<{ id: string; ref: string }> {
  const db = admin()
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: refs } = await db.from('decision').select('ref').eq('org_id', orgId)
    const next = Math.max(1000, ...(refs ?? []).map((r) => Number(/^DEC-(\d+)$/.exec(r.ref)?.[1] ?? 0))) + 1 + attempt
    const { data, error } = await db.from('decision').insert({ ...row, org_id: orgId, ref: `DEC-${next}` } as any).select('id, ref').single()
    if (data) return data
    if (error?.code !== 'WRITE_CONFLICT' && error?.code !== '23505') {
      console.warn('[decision] insert failed', error?.code, error?.message)
      throw new Error('Could not save the decision')
    }
  }
  throw new Error('Busy saving other decisions')
}

/** Today's date in the workspace's time zone, YYYY-MM-DD */
export function dayIn(timeZone: string, at = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  } catch {
    return at.toISOString().slice(0, 10)
  }
}
