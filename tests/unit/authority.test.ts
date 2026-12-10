import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AUTHORITY_RULES, authorityRulesFrom, canConfirm, checkAuthority, describeScope, describeWho, renameTeamInRules, rulesChangedFor, validateAuthority,
  type AuthorityRule, type DecisionMaker,
} from '#shared/authority'

const rule = (id: string, who: Partial<AuthorityRule['who']>, scope: Partial<AuthorityRule['scope']> = {}): AuthorityRule => ({
  id, who: { people: [], titles: [], teams: [], roles: [], ...who }, scope: { teams: [], changeTypes: [], ...scope },
})
const person = (p: Partial<DecisionMaker>): DecisionMaker => ({ userId: 'u1', name: 'Someone', title: '', team: '', role: 'approver', ...p })

const RULES: AuthorityRule[] = [
  rule('ops-director', { titles: ['Operations Director'] }, { teams: ['Operations', 'Support'] }),
  rule('support-manager', { titles: ['Support Manager'] }, { teams: ['Support'], changeTypes: ['procedure', 'wording'] }),
  rule('finance', { teams: ['Finance'] }, { teams: ['Finance'] }),
  rule('cfo', { people: ['u-cfo'] }),
]

describe('checkAuthority', () => {
  it('authorizes someone whose rule covers every team the decision affects', () => {
    const v = checkAuthority(RULES, person({ name: 'Michael Brown', title: 'Operations Director' }), { teams: ['Support', 'Operations'], changeType: 'policy' })
    expect(v).toMatchObject({ status: 'authorized', ruleId: 'ops-director' })
    expect(v.reason).toBe('Michael Brown (Operations Director) can decide changes affecting Operations or Support.')
  })

  it('refuses a decision outside the person’s teams, and says which team is outside', () => {
    const v = checkAuthority(RULES, person({ name: 'Michael Brown', title: 'Operations Director' }), { teams: ['Support', 'Finance'], changeType: 'policy' })
    expect(v.status).toBe('unauthorized')
    expect(v.reason).toContain('it also affects Finance')
  })

  it('refuses a kind of change the rule doesn’t allow', () => {
    const v = checkAuthority(RULES, person({ name: 'Sarah Wilson', title: 'Support Manager' }), { teams: ['Support'], changeType: 'policy' })
    expect(v.status).toBe('unauthorized')
    expect(v.reason).toContain('it is a policy change')
    expect(checkAuthority(RULES, person({ title: 'Support Manager' }), { teams: ['Support'], changeType: 'procedure' }).status).toBe('authorized')
  })

  it('refuses someone no rule mentions', () => {
    const v = checkAuthority(RULES, person({ name: 'James Miller', title: 'Support Associate', team: 'Support' }), { teams: ['Support'], changeType: 'policy' })
    expect(v).toEqual({ status: 'unauthorized', reason: 'No decision authority rule lets James Miller (Support Associate) decide changes affecting Support.' })
  })

  it('can’t check a speaker who isn’t a member', () => {
    expect(checkAuthority(RULES, person({ userId: null, name: 'Guest 3' }), { teams: ['Support'], changeType: 'policy' }).status).toBe('unclear')
  })

  it('can’t settle a team-limited rule when the teams affected are unknown', () => {
    const v = checkAuthority(RULES, person({ title: 'Operations Director' }), { teams: [], changeType: 'policy' })
    expect(v.status).toBe('unclear')
  })

  it('matches by person, team and role, ignoring case and spacing in titles and teams', () => {
    expect(checkAuthority(RULES, person({ userId: 'u-cfo' }), { teams: ['Legal'], changeType: 'policy' }).status).toBe('authorized')
    expect(checkAuthority(RULES, person({ team: ' finance ' }), { teams: ['FINANCE'], changeType: 'policy' }).status).toBe('authorized')
    expect(checkAuthority(RULES, person({ title: 'operations director' }), { teams: ['support'], changeType: null }).status).toBe('authorized')
  })

  it('by default, owners and admins can decide anything and others can’t', () => {
    expect(checkAuthority(DEFAULT_AUTHORITY_RULES, person({ role: 'admin' }), { teams: [], changeType: null }).status).toBe('authorized')
    expect(checkAuthority(DEFAULT_AUTHORITY_RULES, person({ role: 'approver' }), { teams: ['Support'], changeType: 'policy' }).status).toBe('unauthorized')
  })

  it('is the same answer every time', () => {
    const args = [RULES, person({ title: 'Support Manager' }), { teams: ['Support', 'Finance'], changeType: 'policy' as const }] as const
    expect(checkAuthority(...args)).toEqual(checkAuthority(...args))
  })
})

describe('confirming and validating', () => {
  it('lets authorized people, owners and admins confirm; never viewers', () => {
    const scope = { teams: ['Support'], changeType: 'policy' as const }
    expect(canConfirm(RULES, person({ title: 'Operations Director' }), scope)).toBe(true)
    expect(canConfirm(RULES, person({ role: 'owner' }), scope)).toBe(true)
    expect(canConfirm(RULES, person({ title: 'Support Manager' }), scope)).toBe(false)
    expect(canConfirm(RULES, person({ role: 'viewer', title: 'Operations Director' }), scope)).toBe(false)
  })

  it('needs every rule to say who it is for', () => {
    expect(validateAuthority([rule('a', {})])).toEqual(['Rule 1 doesn’t say who it’s for'])
    expect(validateAuthority(RULES)).toEqual([])
  })

  it('falls back to the defaults, never to "anyone", when stored rules are missing or broken', () => {
    expect(authorityRulesFrom(null)).toBe(DEFAULT_AUTHORITY_RULES)
    expect(authorityRulesFrom([{ id: 'x', who: {}, scope: {} }])).toBe(DEFAULT_AUTHORITY_RULES)
    expect(authorityRulesFrom(RULES)).toEqual(RULES)
  })

  it('describes rules in words', () => {
    expect(describeScope({ teams: [], changeTypes: [] })).toBe('any change')
    expect(describeScope({ teams: ['Support'], changeTypes: ['procedure', 'wording'] })).toBe('process changes or wording-only changes affecting Support')
    expect(describeWho({ people: ['u-cfo'], titles: ['Head of Operations'], teams: ['Finance'], roles: ['owner', 'admin'] }, (id) => (id === 'u-cfo' ? 'Dana Cole' : undefined)))
      .toBe('Dana Cole, Head of Operations, the Finance team and owners and admins')
  })
})

describe('rulesChangedFor', () => {
  it('names the rules a new team starts and stops, matching names the way the check does', () => {
    const before = person({ title: 'Analyst', team: 'Operations' })
    const after = person({ title: 'Analyst', team: ' finance ' })
    const { starts, stops } = rulesChangedFor(RULES, before, after)
    expect(starts.map((r) => r.id)).toEqual(['finance'])
    expect(stops).toEqual([])
  })

  it('names a title rule that stops applying, and leaves rules for the person themselves alone', () => {
    const before = person({ userId: 'u-cfo', title: 'Operations Director', team: 'Finance' })
    const after = person({ userId: 'u-cfo', title: 'Head of Finance', team: 'Finance' })
    const { starts, stops } = rulesChangedFor(RULES, before, after)
    expect(starts).toEqual([])
    expect(stops.map((r) => r.id)).toEqual(['ops-director'])
  })

  it('finds nothing when the change doesn’t touch any rule', () => {
    const { starts, stops } = rulesChangedFor(RULES, person({ title: 'Clerk' }), person({ title: 'Senior Clerk' }))
    expect(starts).toEqual([])
    expect(stops).toEqual([])
  })
})

describe('renameTeamInRules', () => {
  const rules = [
    { id: 'a', who: { people: [], titles: ['Support Lead'], teams: ['Support'], roles: [] }, scope: { teams: [' support ', 'Finance'], changeTypes: [] } },
    { id: 'b', who: { people: [], titles: [], teams: ['Finance'], roles: [] }, scope: { teams: [], changeTypes: ['wording' as const] } },
  ]

  it('renames the team in who a rule names and what it covers, in any spelling, and leaves titles alone', () => {
    const next = renameTeamInRules(rules, 'Support', 'Customer Care')
    expect(next[0]!.who).toEqual({ people: [], titles: ['Support Lead'], teams: ['Customer Care'], roles: [] })
    expect(next[0]!.scope.teams).toEqual(['Customer Care', 'Finance'])
    expect(next[1]).toBe(rules[1])
  })

  it('drops a repeat the rename creates', () => {
    expect(renameTeamInRules(rules, 'Support', 'Finance')[0]!.scope.teams).toEqual(['Finance'])
  })

  it('returns the same rules when none name the team, so nothing looks edited', () => {
    expect(renameTeamInRules(rules, 'Legal', 'Compliance')).toBe(rules)
  })
})
