import { z } from 'zod'
import { CHANGE_TYPES, renameTeamIn, type ChangeType } from './workflow/index.ts'

/*
 * Decision authority: who may make which decisions. The AI reads a conversation and says what was
 * decided, by whom, for which teams and what kind of change; these rules then decide, the same way
 * every time, whether that person was allowed to. Anything the rules can't settle goes to a person.
 *
 * A rule names people (by person, job title, team or workspace role) and what they may decide (the
 * teams a change affects and the kinds of change). Empty scope lists mean "any".
 */

export type MemberRole = 'owner' | 'admin' | 'approver' | 'viewer'

export interface AuthorityRule {
  id: string
  who: { people: string[]; titles: string[]; teams: string[]; roles: MemberRole[] }
  scope: { teams: string[]; changeTypes: ChangeType[] }
  /** Why the rule exists, for whoever reads it later */
  note?: string
}

/** The person whose message made it a decision, as far as Sopee could tell */
export interface DecisionMaker {
  /** Null when the speaker couldn't be matched to a member */
  userId: string | null
  name: string
  title: string
  team: string
  role: MemberRole | null
}

export interface DecisionScope { teams: string[]; changeType: ChangeType | null }

export type AuthorityVerdict =
  | { status: 'authorized'; ruleId: string; reason: string }
  | { status: 'unauthorized'; reason: string }
  | { status: 'unclear'; reason: string }

/** Until a workspace writes its own: owners and admins can decide anything; everyone else is checked by a person. */
export const DEFAULT_AUTHORITY_RULES: AuthorityRule[] = [
  { id: 'default-admins', who: { people: [], titles: [], teams: [], roles: ['owner', 'admin'] }, scope: { teams: [], changeTypes: [] }, note: 'Owners and admins can decide any change.' },
]

const text = z.string().trim().min(1).max(100)
export const AuthorityRuleSchema = z.object({
  id: z.string().trim().min(1).max(64),
  who: z.object({
    people: z.array(z.string().min(1).max(64)).max(100).default([]),
    titles: z.array(text).max(50).default([]),
    teams: z.array(text).max(50).default([]),
    roles: z.array(z.enum(['owner', 'admin', 'approver', 'viewer'])).max(4).default([]),
  }),
  scope: z.object({
    teams: z.array(text).max(50).default([]),
    changeTypes: z.array(z.enum(Object.keys(CHANGE_TYPES) as [ChangeType, ...ChangeType[]])).max(4).default([]),
  }),
  note: z.string().trim().max(300).optional(),
})
export const AuthorityRulesSchema = z.array(AuthorityRuleSchema).max(50)

/** Problems that stop rules being saved, in words */
export function validateAuthority(rules: AuthorityRule[]): string[] {
  const issues: string[] = []
  const parsed = AuthorityRulesSchema.safeParse(rules)
  if (!parsed.success) return [parsed.error.issues[0]?.message ?? 'The rules are not valid']
  const ids = new Set<string>()
  rules.forEach((r, n) => {
    if (ids.has(r.id)) issues.push(`Rule ${n + 1} repeats another rule’s id`)
    ids.add(r.id)
    const w = r.who
    if (!w.people.length && !w.titles.length && !w.teams.length && !w.roles.length) issues.push(`Rule ${n + 1} doesn’t say who it’s for`)
  })
  return issues
}

/** Rules as stored, made safe to use: anything invalid falls back to the defaults (never to "anyone"). */
export function authorityRulesFrom(stored: unknown): AuthorityRule[] {
  const parsed = AuthorityRulesSchema.safeParse(stored)
  if (!parsed.success || !parsed.data.length) return DEFAULT_AUTHORITY_RULES
  return validateAuthority(parsed.data as AuthorityRule[]).length ? DEFAULT_AUTHORITY_RULES : parsed.data as AuthorityRule[]
}

const norm = (s: string) => s.trim().toLowerCase()
const has = (list: string[], v: string) => !!v.trim() && list.some((x) => norm(x) === norm(v))
const or = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`)
const and = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const typeLabel = (t: ChangeType) => CHANGE_TYPES[t]?.label.toLowerCase() ?? t

/** Whether a rule is about this person */
export function ruleAppliesTo(rule: AuthorityRule, maker: DecisionMaker): boolean {
  const w = rule.who
  return (!!maker.userId && w.people.includes(maker.userId))
    || has(w.titles, maker.title)
    || has(w.teams, maker.team)
    || (!!maker.role && w.roles.includes(maker.role))
}

/** Which rules start and stop applying to someone when their title, team or role changes */
export function rulesChangedFor(rules: AuthorityRule[], before: DecisionMaker, after: DecisionMaker): { starts: AuthorityRule[]; stops: AuthorityRule[] } {
  return {
    starts: rules.filter((r) => !ruleAppliesTo(r, before) && ruleAppliesTo(r, after)),
    stops: rules.filter((r) => ruleAppliesTo(r, before) && !ruleAppliesTo(r, after)),
  }
}

/** The rules with a team renamed in who they name and what they cover (a department rename, applied to unsaved edits) */
export function renameTeamInRules(rules: AuthorityRule[], from: string, to: string): AuthorityRule[] {
  let changed = false
  const next = rules.map((r) => {
    const who = renameTeamIn(r.who.teams, from, to)
    const scope = renameTeamIn(r.scope.teams, from, to)
    if (who === r.who.teams && scope === r.scope.teams) return r
    changed = true
    return { ...r, who: { ...r.who, teams: who }, scope: { ...r.scope, teams: scope } }
  })
  return changed ? next : rules
}

/** The teams in the decision a rule doesn't cover (all covered: empty) */
function uncovered(rule: AuthorityRule, scope: DecisionScope): { teams: string[]; type: boolean; unknownTeams: boolean } {
  const unknownTeams = !!rule.scope.teams.length && !scope.teams.length
  const teams = rule.scope.teams.length ? scope.teams.filter((t) => !has(rule.scope.teams, t)) : []
  const type = !!rule.scope.changeTypes.length && (!scope.changeType || !rule.scope.changeTypes.includes(scope.changeType))
  return { teams, type, unknownTeams }
}

const PLURAL: Record<ChangeType, string> = { policy: 'policy changes', procedure: 'process changes', contact: 'contact or tool changes', wording: 'wording-only changes' }

/** "policy changes affecting Finance or Support", "any change" */
export function describeScope(scope: AuthorityRule['scope']): string {
  const kinds = scope.changeTypes.length ? or(scope.changeTypes.map((t) => PLURAL[t] ?? t)) : 'changes'
  if (!scope.teams.length) return scope.changeTypes.length ? `${kinds} for any team` : 'any change'
  return `${kinds} affecting ${or(scope.teams)}`
}

/** "Head of Operations, the Finance team, owners and admins" */
export function describeWho(who: AuthorityRule['who'], nameOf: (id: string) => string | undefined = () => undefined): string {
  const roles = who.roles.map((r) => `${r}s`)
  const parts = [
    ...who.people.map((id) => nameOf(id) ?? 'a former member'),
    ...who.titles,
    ...who.teams.map((t) => `the ${t} team`),
    ...(roles.length ? [and(roles)] : []),
  ]
  return and(parts) || 'nobody'
}

/**
 * Whether the person who made a decision was allowed to, under the rules. Deterministic: the same
 * decision and rules always give the same answer.
 */
export function checkAuthority(rules: AuthorityRule[], maker: DecisionMaker, scope: DecisionScope): AuthorityVerdict {
  const who = maker.title ? `${maker.name} (${maker.title})` : maker.name
  if (!maker.userId) {
    return { status: 'unclear', reason: `Sopee couldn’t match ${maker.name || 'the speaker'} to a member of this workspace, so it can’t check their authority.` }
  }
  const theirs = rules.filter((r) => ruleAppliesTo(r, maker))
  for (const r of theirs) {
    const u = uncovered(r, scope)
    if (!u.teams.length && !u.type && !u.unknownTeams) {
      return { status: 'authorized', ruleId: r.id, reason: `${who} can decide ${describeScope(r.scope)}.` }
    }
  }
  if (!theirs.length) {
    const what = scope.teams.length ? `changes affecting ${and(scope.teams)}` : 'changes like this'
    return { status: 'unauthorized', reason: `No decision authority rule lets ${who} decide ${what}.` }
  }
  // They can decide some things: say what's outside it
  if (theirs.every((r) => uncovered(r, scope).unknownTeams)) {
    return { status: 'unclear', reason: `${who} can decide ${or(theirs.map((r) => describeScope(r.scope)))}, but Sopee couldn’t tell which teams this affects.` }
  }
  const best = theirs.map((r) => ({ r, u: uncovered(r, scope) })).sort((a, b) => a.u.teams.length + Number(a.u.type) - (b.u.teams.length + Number(b.u.type)))[0]!
  const outside = [
    ...(best.u.teams.length ? [`it also affects ${and(best.u.teams)}`] : []),
    ...(best.u.type ? [scope.changeType ? `it is a ${typeLabel(scope.changeType)}` : 'its kind of change isn’t clear'] : []),
  ]
  return { status: 'unauthorized', reason: `${who} can decide ${describeScope(best.r.scope)}, but ${and(outside)}.` }
}

/** Who can settle a decision the rules couldn't: anyone the rules authorize for it, and owners and admins. */
export function canConfirm(rules: AuthorityRule[], person: DecisionMaker, scope: DecisionScope): boolean {
  if (person.role === 'owner' || person.role === 'admin') return true
  if (person.role === 'viewer') return false
  return checkAuthority(rules, person, scope).status === 'authorized'
}
