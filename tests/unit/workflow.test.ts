import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS, DOCUMENT_OWNER, changeSource, defaultPolicy, describeCondition, effectivePolicy, explain, overlaps, parsePolicy, renameTeamIn, renameTeamInPolicy, route, stepName, validate,
  type ApprovalPolicy, type ApprovalRule, type RoutingContext,
} from '#shared/workflow'

const policy: ApprovalPolicy = {
  version: 2,
  rules: [
    { id: 'fin', name: 'Finance changes', match: 'all', conditions: [{ id: 'c1', field: 'team', values: ['Finance'] }],
      steps: [{ id: 's1', label: 'Finance review', mode: 'any', approvers: ['priya', 'raj'] }, { id: 's2', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }] },
    { id: 'sup', name: 'Support changes', match: 'all', conditions: [{ id: 'c2', field: 'team', values: ['Customer Support', 'Support'] }],
      steps: [{ id: 's3', label: 'Support lead', mode: 'all', approvers: ['maria'] }] },
    { id: 'risky', name: 'Unsure or legal', match: 'any', conditions: [{ id: 'c3', field: 'confidence_below', values: ['0.8'] }, { id: 'c4', field: 'keyword', values: ['contract'] }],
      steps: [{ id: 's4', label: 'Legal', mode: 'all', approvers: ['dan'] }] },
  ],
  fallback: [{ id: 'f1', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }],
}
const ctx = (over: Partial<RoutingContext> = {}): RoutingContext => ({
  documentId: 'doc1', documentOwnerId: 'linda', impactedTeams: [], text: 'Refunds within 30 days', confidence: 0.95, source: 'slack', ...over,
})

describe('route', () => {
  it('uses the first rule that matches, in order', () => {
    const r = explain(policy, ctx({ impactedTeams: ['Finance', 'Support'] }))
    expect(r.rule?.id).toBe('fin')
    expect(r.stages.map((s) => [s.label, s.mode, s.approvers])).toEqual([['Finance review', 'any', ['priya', 'raj']], ['SOP owner', 'all', ['linda']]])
  })

  it('sends different teams to different people', () => {
    expect(route(policy, ctx({ impactedTeams: ['customer support'] })).map((s) => s.approvers)).toEqual([['maria']])
  })

  it('falls back to the default when no rule matches', () => {
    const r = explain(policy, ctx({ impactedTeams: ['Facilities'] }))
    expect(r.rule).toBeNull()
    expect(r.stages).toEqual([{ stepId: 'f1', label: 'SOP owner', mode: 'all', approvers: ['linda'] }])
  })

  it('matches "any" rules on any one condition', () => {
    expect(explain(policy, ctx({ confidence: 0.6 })).rule?.id).toBe('risky')
    expect(explain(policy, ctx({ text: 'Update the vendor CONTRACT terms' })).rule?.id).toBe('risky')
  })

  it('does not ask the same person twice and drops a missing SOP owner', () => {
    const p: ApprovalPolicy = { version: 2, rules: [], fallback: [
      { id: 'a', label: 'Owner', mode: 'all', approvers: [DOCUMENT_OWNER] },
      { id: 'b', label: 'Ops', mode: 'all', approvers: ['linda', 'james'] },
    ] }
    expect(route(p, ctx()).map((s) => s.approvers)).toEqual([['linda'], ['james']])
    expect(route(p, ctx({ documentOwnerId: null })).map((s) => s.approvers)).toEqual([['linda', 'james']])
  })

  it('matches on SOP and on where the change came from', () => {
    const p: ApprovalPolicy = { version: 2, fallback: defaultPolicy().fallback, rules: [
      { id: 'doc', name: 'Runbook', match: 'all', conditions: [{ id: 'c', field: 'document', values: ['doc9'] }], steps: [{ id: 's', label: 'Ops', mode: 'all', approvers: ['james'] }] },
      { id: 'mtg', name: 'From meetings', match: 'all', conditions: [{ id: 'c', field: 'source', values: ['meeting'] }], steps: [{ id: 's', label: 'Chair', mode: 'all', approvers: ['tom'] }] },
    ] }
    expect(explain(p, ctx({ documentId: 'doc9' })).rule?.id).toBe('doc')
    expect(explain(p, ctx({ source: changeSource('zoom') })).rule?.id).toBe('mtg')
    expect(changeSource(null)).toBe('person')
  })
})

describe('step names', () => {
  const names: Record<string, string> = { sarah: 'Sarah Kim', priya: 'Priya Nair', raj: 'Raj Patel', dan: 'Dan Reyes' }
  it('names unnamed steps after their people', () => {
    expect(stepName(['sarah'], 'all', (id) => names[id])).toBe('Sarah Kim')
    expect(stepName(['priya', 'raj'], 'any', (id) => names[id])).toBe('Priya Nair or Raj Patel')
    expect(stepName([DOCUMENT_OWNER, 'priya', 'dan'], 'all', (id) => names[id])).toBe('SOP owner and 2 others')
    expect(stepName(['gone'], 'all', (id) => names[id])).toBe('Someone')
  })
  it('uses those names when routing, and "Step n" without a lookup', () => {
    const p: ApprovalPolicy = { version: 2, rules: [], fallback: [{ id: 'a', label: ' ', mode: 'all', approvers: ['sarah'] }, { id: 'b', label: '', mode: 'all', approvers: [DOCUMENT_OWNER] }] }
    expect(route(p, ctx(), { nameOf: (id) => names[id] }).map((s) => s.label)).toEqual(['Sarah Kim', 'SOP owner'])
    expect(route(p, ctx()).map((s) => s.label)).toEqual(['Step 1', 'Step 2'])
  })
})

describe('why each rule did or did not apply', () => {
  const dir = { documentTitle: (id: string) => ({ doc1: 'Customer Refund Policy', doc9: 'Incident Runbook' })[id] }
  it('explains the match, the skips before it and the rules after it', () => {
    const p: ApprovalPolicy = { ...policy, rules: [
      { id: 'inc', name: 'Incident', match: 'all', conditions: [{ id: 'c0', field: 'document', values: ['doc9'] }], steps: policy.fallback },
      ...policy.rules,
    ] }
    const r = explain(p, ctx({ impactedTeams: ['Finance'] }), dir)
    expect(r.checks).toEqual([
      { ruleId: 'inc', status: 'skipped', reason: 'The SOP isn’t Incident Runbook' },
      { ruleId: 'fin', status: 'matched', reason: 'Finance is an affected team' },
      { ruleId: 'sup', status: 'not_checked', reason: 'An earlier rule already matched' },
      { ruleId: 'risky', status: 'not_checked', reason: 'An earlier rule already matched' },
      { ruleId: null, status: 'not_checked', reason: 'An earlier rule already matched' },
    ])
  })
  it('explains why nothing matched', () => {
    const r = explain(policy, ctx({ impactedTeams: ['Legal'] }), dir)
    expect(r.checks.map((c) => c.reason)).toEqual(['Finance isn’t affected', 'Customer Support or Support aren’t affected', 'None of its conditions match', 'No rule matched'])
    expect(r.checks.at(-1)!.status).toBe('matched')
  })
})

describe('change type', () => {
  const highRisk: ApprovalRule = { id: 'hr', name: 'High-risk finance', match: 'all',
    conditions: [{ id: 'a', field: 'team', values: ['Finance'] }, { id: 'b', field: 'change_type', values: ['policy'] }],
    steps: [{ id: 's', label: 'Compliance', mode: 'all', approvers: ['dan'] }] }
  const p: ApprovalPolicy = { ...policy, rules: [highRisk, ...policy.rules] }
  it('needs both conditions when combined with AND', () => {
    expect(explain(p, ctx({ impactedTeams: ['Finance'], changeType: 'policy' })).rule?.id).toBe('hr')
    const r = explain(p, ctx({ impactedTeams: ['Finance'], changeType: 'wording' }))
    expect(r.rule?.id).toBe('fin')
    expect(r.checks[0]!.reason).toBe('It’s a wording only, not policy change')
    expect(explain(p, ctx({ impactedTeams: ['Finance'] })).checks[0]!.reason).toBe('No change type was given')
  })
})

describe('who can actually approve', () => {
  const p: ApprovalPolicy = { version: 2, rules: [], settings: DEFAULT_SETTINGS, fallback: [
    { id: 'own', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] },
    { id: 'ops', label: 'Ops', mode: 'all', approvers: ['james', 'viewer1'] },
  ] }
  const dir = { canApprove: new Set(['linda', 'james', 'alex']), admins: ['alex', 'linda'], nameOf: (id: string) => ({ linda: 'Linda Park' })[id] }
  it('drops viewers and people who left', () => {
    expect(route(p, ctx(), dir).map((s) => s.approvers)).toEqual([['linda'], ['james']])
  })
  it('stops people approving their own change, and asks an admin instead', () => {
    const [own, ops] = route(p, ctx({ proposerId: 'linda' }), dir)
    expect(own).toMatchObject({ approvers: ['alex'], mode: 'any', note: 'Linda Park proposed it, so they can’t approve it. Nobody on this step can approve, so an admin is asked instead' })
    expect(ops!.approvers).toEqual(['james'])
  })
  it('can skip empty steps or allow self-approval instead', () => {
    expect(route({ ...p, settings: { selfApproval: 'block', emptyStep: 'skip' } }, ctx({ proposerId: 'linda' }), dir).map((s) => s.label)).toEqual(['Ops'])
    expect(route({ ...p, settings: { selfApproval: 'allow', emptyStep: 'admins' } }, ctx({ proposerId: 'linda' }), dir)[0]!.approvers).toEqual(['linda'])
  })
  it('asks an admin when the SOP has no owner', () => {
    expect(route(p, ctx({ documentOwnerId: null }), dir)[0]).toMatchObject({ approvers: ['alex', 'linda'], note: 'This SOP has no owner. Nobody on this step can approve, so an admin is asked instead' })
  })
})

describe('overlapping rules', () => {
  const step = [{ id: 's', label: '', mode: 'all' as const, approvers: ['x'] }]
  const rule = (id: string, conditions: ApprovalRule['conditions'], match: 'all' | 'any' = 'all'): ApprovalRule => ({ id, name: id, match, conditions, steps: step })
  const p = (...rules: ApprovalRule[]): ApprovalPolicy => ({ version: 2, rules, fallback: step })
  const dir = { documentTitle: () => 'Incident Runbook' }
  it('warns when a change can match two rules', () => {
    expect(overlaps(p(rule('fin', [{ id: 'a', field: 'team', values: ['Finance'] }]), rule('sec', [{ id: 'b', field: 'team', values: ['Security'] }])), dir))
      .toEqual([{ ruleId: 'sec', otherId: 'fin', kind: 'some', example: 'a change affecting Finance and Security' }])
    expect(overlaps(p(rule('inc', [{ id: 'a', field: 'document', values: ['d9'] }]), rule('fin', [{ id: 'b', field: 'team', values: ['Finance'] }])), dir)[0]!.example)
      .toBe('a change to Incident Runbook affecting Finance')
  })
  it('says when a rule can never apply because one above always wins', () => {
    const w = overlaps(p(
      rule('fin', [{ id: 'a', field: 'team', values: ['Finance'] }]),
      rule('finpol', [{ id: 'b', field: 'team', values: ['finance'] }, { id: 'c', field: 'change_type', values: ['policy'] }]),
    ))
    expect(w).toEqual([{ ruleId: 'finpol', otherId: 'fin', kind: 'never' }])
  })
  it('does not warn about rules that can never both match', () => {
    expect(overlaps(p(rule('a', [{ id: 'a', field: 'source', values: ['slack'] }]), rule('b', [{ id: 'b', field: 'source', values: ['meeting'] }])))).toEqual([])
  })
  it('flags a rule whose conditions contradict each other', () => {
    expect(overlaps(p(rule('x', [{ id: 'a', field: 'source', values: ['slack'] }, { id: 'b', field: 'source', values: ['meeting'] }])))).toEqual([{ ruleId: 'x', otherId: 'x', kind: 'impossible' }])
  })
})

describe('validate', () => {
  it('accepts a complete policy', () => {
    expect(validate(policy, { memberIds: new Set(['priya', 'raj', 'maria', 'dan']) })).toEqual([])
  })

  it('flags rules that can never match, empty steps, missing values and former members', () => {
    const bad: ApprovalPolicy = { version: 2, fallback: [], rules: [
      { id: 'r1', name: 'Empty', match: 'all', conditions: [], steps: [{ id: 's', label: '', mode: 'all', approvers: [] }] },
      { id: 'r2', name: '', match: 'all', conditions: [{ id: 'c', field: 'team', values: [] }], steps: [{ id: 's2', label: '', mode: 'all', approvers: ['ghost'] }] },
    ] }
    const msgs = validate(bad, { memberIds: new Set(['linda']) }).map((i) => i.message)
    expect(msgs).toEqual(expect.arrayContaining([
      '“Empty” needs a condition, or it can never match.',
      '“Empty”, step 1 has nobody to approve it.',
      'Rule 2: choose a value for “Team affected”.',
      'Rule 2, step 1 includes someone who can’t approve (they left or are a viewer).',
      'The default needs at least one approval step.',
    ]))
  })
})

describe('describeCondition', () => {
  it('reads like a sentence', () => {
    expect(describeCondition({ id: 'c', field: 'team', values: ['Finance', 'Legal', 'IT'] })).toBe('Team affected is Finance, Legal or IT')
    expect(describeCondition({ id: 'c', field: 'confidence_below', values: ['0.75'] })).toBe('Sopee’s confidence is below 75%')
    expect(describeCondition({ id: 'c', field: 'document', values: ['d1'] }, () => 'Refund Policy')).toBe('SOP is Refund Policy')
  })
})

describe('parsePolicy and the earlier canvas format', () => {
  it('round-trips and rejects malformed input', () => {
    expect(parsePolicy(JSON.parse(JSON.stringify(policy)))).toEqual({ ...policy, settings: DEFAULT_SETTINGS })
    expect(parsePolicy({ ...policy, settings: { selfApproval: 'allow', emptyStep: 'skip' } })!.settings).toEqual({ selfApproval: 'allow', emptyStep: 'skip' })
    expect(parsePolicy({ version: 2, rules: [{ conditions: [{ field: 'nope', values: [] }], steps: [] }], fallback: [] })).toBeNull()
    expect(parsePolicy('nope')).toBeNull()
  })

  it('converts a branching canvas graph into rules plus a default', () => {
    const at = { x: 0, y: 0 }
    const graph = {
      nodes: [
        { id: 't', type: 'trigger', position: at },
        { id: 'c', type: 'condition', position: at, data: { field: 'team', value: 'Finance' } },
        { id: 'fin', type: 'approval', position: at, data: { label: 'Finance review', mode: 'any', approvers: ['priya'] } },
        { id: 'own', type: 'approval', position: at, data: { label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] } },
        { id: 'p', type: 'publish', position: at },
      ],
      edges: [
        { id: 'e1', source: 't', target: 'c' }, { id: 'e2', source: 'c', target: 'fin', sourceHandle: 'yes' }, { id: 'e3', source: 'c', target: 'own', sourceHandle: 'no' },
        { id: 'e4', source: 'fin', target: 'own' }, { id: 'e5', source: 'own', target: 'p' },
      ],
    }
    const p = parsePolicy(graph)!
    expect(p.rules).toHaveLength(1)
    expect(p.rules[0]!.name).toBe('Finance changes')
    expect(p.rules[0]!.steps.map((s) => s.label)).toEqual(['Finance review', 'SOP owner'])
    expect(p.fallback.map((s) => s.label)).toEqual(['SOP owner'])
  })

  it('folds old per-SOP workflows into leading rules', () => {
    const p = effectivePolicy([
      { document_id: null, graph: policy },
      { document_id: 'doc9', name: 'Incident runbook workflow', graph: { version: 2, rules: [], fallback: [{ id: 'x', label: 'Ops', mode: 'all', approvers: ['james'] }] } },
    ])
    expect(p.rules[0]!.name).toBe('Incident runbook')
    expect(explain(p, ctx({ documentId: 'doc9', impactedTeams: ['Finance'] })).rule?.name).toBe('Incident runbook')
  })
})

describe('renaming a team', () => {
  it('renames it in a list in any spelling, keeps the order and drops a repeat it creates', () => {
    expect(renameTeamIn(['Ops', ' support ', 'Finance'], 'Support', 'Customer Care')).toEqual(['Ops', 'Customer Care', 'Finance'])
    expect(renameTeamIn(['Support', 'Finance'], 'support', 'Finance')).toEqual(['Finance'])
    const list = ['Ops']
    expect(renameTeamIn(list, 'Support', 'Care')).toBe(list)
  })

  it('renames team conditions only, not keywords or rule names', () => {
    const p: ApprovalPolicy = {
      ...policy,
      rules: [
        ...policy.rules,
        { id: 'kw', name: 'Support wording', match: 'all', conditions: [{ id: 'k', field: 'keyword', values: ['Support'] }], steps: [] },
      ],
    }
    const next = renameTeamInPolicy(p, 'Support', 'Customer Care')
    const sup = next.rules.find((r) => r.id === 'sup')!
    expect(sup.name).toBe('Support changes')
    expect(sup.conditions[0]!.values).toEqual(['Customer Support', 'Customer Care'])
    expect(next.rules.find((r) => r.id === 'kw')).toBe(p.rules.find((r) => r.id === 'kw'))
    expect(next.rules.find((r) => r.id === 'fin')).toBe(p.rules.find((r) => r.id === 'fin'))
  })

  it('returns the same policy when no rule names the team', () => {
    expect(renameTeamInPolicy(policy, 'Legal', 'Compliance')).toBe(policy)
  })
})
