/*
 * Approval rules: who has to approve a proposed SOP change, and in what order.
 *
 * A workspace has one policy: an ordered list of rules plus a default. Each rule says
 * "when <conditions>, these steps approve". Rules are checked top to bottom and the first
 * that matches decides; if none match, the default steps apply. Each step is a group of people
 * where all must approve, or any one is enough. Steps run in order.
 *
 * explain() turns a policy plus the facts about one change into the approval stages to create,
 * and says why each rule did or didn't apply. The server runs it when a change is proposed;
 * the editor and the propose dialog run it to preview.
 */

export type ConditionField = 'team' | 'document' | 'change_type' | 'keyword' | 'source' | 'confidence_below'
export type ApprovalMode = 'all' | 'any'
export type ChangeSource = 'slack' | 'teams' | 'meeting' | 'person'
export type ChangeType = 'policy' | 'procedure' | 'contact' | 'wording'

export interface Condition { id: string; field: ConditionField; values: string[] }
export interface ApprovalStep { id: string; label: string; mode: ApprovalMode; approvers: string[] }
export interface ApprovalRule { id: string; name: string; match: 'all' | 'any'; conditions: Condition[]; steps: ApprovalStep[] }
export interface ApprovalSettings {
  /** Whether the person who proposed a change may approve it. */
  selfApproval: 'block' | 'allow'
  /** When nobody on a step can approve (they left, are viewers, or proposed it): ask admins, or skip the step. */
  emptyStep: 'admins' | 'skip'
}
export interface ApprovalPolicy { version: 2; rules: ApprovalRule[]; fallback: ApprovalStep[]; settings?: ApprovalSettings }

export const DEFAULT_SETTINGS: ApprovalSettings = { selfApproval: 'block', emptyStep: 'admins' }

/** Approver placeholder resolved at routing time to the changed SOP's owner. */
export const DOCUMENT_OWNER = 'owner:document'

export interface RoutingContext {
  documentId: string
  /** Resolves DOCUMENT_OWNER; when the SOP has no owner the placeholder is dropped. */
  documentOwnerId?: string | null
  impactedTeams: string[]
  /** Searched by "mentions" conditions: the decision summary, title, reason and new text. */
  text: string
  confidence: number
  source: ChangeSource
  changeType?: ChangeType | null
  /** The person sending the change, for the self-approval setting. */
  proposerId?: string | null
}

/** Who is in the workspace. Without it, routing works on the rules alone (no one is filtered out). */
export interface Directory {
  nameOf?: (id: string) => string | undefined
  documentTitle?: (id: string) => string | undefined
  /** Members who may approve (not viewers). */
  canApprove?: Set<string>
  /** Owners and admins, asked when a step is left with nobody. */
  admins?: string[]
}

export interface Stage { stepId: string; label: string; mode: ApprovalMode; approvers: string[]; note?: string }
export interface RuleCheck { ruleId: string | null; status: 'matched' | 'skipped' | 'not_checked'; reason: string }
export interface Routing { rule: ApprovalRule | null; stages: Stage[]; checks: RuleCheck[] }
export interface ValidationIssue { ruleId?: string; stepId?: string; conditionId?: string; message: string }
export interface OverlapWarning { ruleId: string; otherId: string; kind: 'never' | 'some' | 'impossible'; example?: string }

export const CONDITION_FIELDS: Record<ConditionField, { label: string; verb: string; placeholder: string }> = {
  team: { label: 'Team affected', verb: 'is', placeholder: 'Finance' },
  document: { label: 'SOP', verb: 'is', placeholder: 'Choose SOPs' },
  change_type: { label: 'Change type', verb: 'is', placeholder: 'Policy change' },
  keyword: { label: 'Change mentions', verb: 'any of', placeholder: 'refund, chargeback' },
  source: { label: 'Comes from', verb: 'is', placeholder: 'Slack' },
  confidence_below: { label: 'Sopee’s confidence', verb: 'is below', placeholder: '80%' },
}
export const SOURCES: Record<ChangeSource, string> = { slack: 'Slack', teams: 'Microsoft Teams', meeting: 'A meeting', person: 'Someone proposing it' }
export const CHANGE_TYPES: Record<ChangeType, { label: string; hint: string }> = {
  policy: { label: 'Policy change', hint: 'What’s allowed, limits, or who decides' },
  procedure: { label: 'Process change', hint: 'Steps, their order, timing or handoffs' },
  contact: { label: 'Contacts or tools', hint: 'Who to contact, or which system or link to use' },
  wording: { label: 'Wording only', hint: 'Clearer wording, same meaning' },
}
const SOURCE_NOUN: Record<ChangeSource, string> = { slack: 'Slack', teams: 'Microsoft Teams', meeting: 'a meeting', person: 'someone proposing it directly' }

/** Maps a conversation's source to the coarser source rules match on. */
export function changeSource(conversationSource: string | null | undefined): ChangeSource {
  if (!conversationSource) return 'person'
  if (conversationSource === 'slack' || conversationSource === 'teams') return conversationSource
  return 'meeting'
}

const lower = (s: string) => s.trim().toLowerCase()
const or = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`)
const and = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const pct = (v: number | string) => `${Math.round(Number(v) * 100)}%`
const quoted = (xs: string[]) => xs.map((v) => `“${v}”`)
const typeLabel = (v: string) => CHANGE_TYPES[v as ChangeType]?.label ?? v

/** "Team affected is Finance or Support" */
export function describeCondition(c: Condition, documentTitle: (id: string) => string | undefined = () => undefined): string {
  const f = CONDITION_FIELDS[c.field]
  if (!c.values.length) return `${f.label} …`
  if (c.field === 'confidence_below') return `${f.label} is below ${pct(c.values[0]!)}`
  if (c.field === 'keyword') return `${f.label} ${or(quoted(c.values))}`
  if (c.field === 'document') return `${f.label} is ${or(c.values.map((v) => documentTitle(v) ?? 'a deleted SOP'))}`
  if (c.field === 'source') return `${f.label} ${or(c.values.map((v) => SOURCES[v as ChangeSource] ?? v))}`
  if (c.field === 'change_type') return `${f.label} is ${or(c.values.map(typeLabel))}`
  return `${f.label} is ${or(c.values)}`
}

export function matchCondition(c: Condition, ctx: RoutingContext): boolean {
  switch (c.field) {
    case 'team': return ctx.impactedTeams.some((t) => c.values.some((v) => lower(v) === lower(t)))
    case 'document': return c.values.includes(ctx.documentId)
    case 'change_type': return !!ctx.changeType && c.values.includes(ctx.changeType)
    case 'keyword': return c.values.some((w) => lower(w) && lower(ctx.text).includes(lower(w)))
    case 'source': return c.values.includes(ctx.source)
    case 'confidence_below': return ctx.confidence < Number(c.values[0])
  }
}

export function ruleMatches(rule: ApprovalRule, ctx: RoutingContext): boolean {
  if (!rule.conditions.length) return false
  return rule.match === 'any' ? rule.conditions.some((c) => matchCondition(c, ctx)) : rule.conditions.every((c) => matchCondition(c, ctx))
}

/** Why a condition did or didn't match this change, as a short sentence. */
export function conditionReason(c: Condition, ctx: RoutingContext, dir: Directory = {}): string {
  const ok = matchCondition(c, ctx)
  const title = (id: string) => dir.documentTitle?.(id) ?? 'a deleted SOP'
  switch (c.field) {
    case 'team': {
      if (ok) {
        const hit = ctx.impactedTeams.filter((t) => c.values.some((v) => lower(v) === lower(t)))
        return `${and(hit)} ${hit.length > 1 ? 'are affected teams' : 'is an affected team'}`
      }
      if (!ctx.impactedTeams.length) return 'No teams are affected'
      return `${or(c.values)} ${c.values.length > 1 ? 'aren’t' : 'isn’t'} affected`
    }
    case 'document': return ok ? `The SOP is ${title(ctx.documentId)}` : `The SOP isn’t ${or(c.values.map(title))}`
    case 'change_type':
      if (ok) return `It’s a ${typeLabel(ctx.changeType!).toLowerCase()}`
      return ctx.changeType ? `It’s a ${typeLabel(ctx.changeType).toLowerCase()}, not ${or(c.values.map((v) => typeLabel(v).toLowerCase()))}` : 'No change type was given'
    case 'keyword': {
      const hit = c.values.find((w) => lower(w) && lower(ctx.text).includes(lower(w)))
      return hit ? `The change mentions “${hit}”` : `The change doesn’t mention ${or(quoted(c.values))}`
    }
    case 'source':
      if (ok) return ctx.source === 'person' ? 'Someone proposed it directly' : `It came from ${SOURCE_NOUN[ctx.source]}`
      return `It didn’t come from ${or(c.values.map((v) => SOURCE_NOUN[v as ChangeSource] ?? v))}`
    case 'confidence_below':
      if (ctx.source === 'person') return 'A person proposed it, so there’s no confidence score'
      return ok ? `Sopee is ${pct(ctx.confidence)} sure, below ${pct(c.values[0]!)}` : `Sopee is ${pct(ctx.confidence)} sure, not below ${pct(c.values[0]!)}`
  }
}

export function validate(policy: ApprovalPolicy, opts: { memberIds?: Set<string> } = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const checkSteps = (steps: ApprovalStep[], where: string, ruleId?: string) => {
    if (!steps.length) issues.push({ ruleId, message: `${where} needs at least one approval step.` })
    steps.forEach((s, n) => {
      const real = s.approvers.filter((a) => a === DOCUMENT_OWNER || !opts.memberIds || opts.memberIds.has(a))
      if (!s.approvers.length) issues.push({ ruleId, stepId: s.id, message: `${where}, step ${n + 1} has nobody to approve it.` })
      else if (real.length < s.approvers.length) issues.push({ ruleId, stepId: s.id, message: `${where}, step ${n + 1} includes someone who can’t approve (they left or are a viewer).` })
    })
  }
  policy.rules.forEach((r, i) => {
    const where = r.name.trim() ? `“${r.name.trim()}”` : `Rule ${i + 1}`
    if (!r.conditions.length) issues.push({ ruleId: r.id, message: `${where} needs a condition, or it can never match.` })
    for (const c of r.conditions) {
      if (!c.values.filter((v) => v.trim()).length) issues.push({ ruleId: r.id, conditionId: c.id, message: `${where}: choose a value for “${CONDITION_FIELDS[c.field].label}”.` })
      else if (c.field === 'confidence_below' && !(Number(c.values[0]) > 0 && Number(c.values[0]) <= 1)) issues.push({ ruleId: r.id, conditionId: c.id, message: `${where}: confidence must be between 1% and 100%.` })
    }
    checkSteps(r.steps, where, r.id)
  })
  checkSteps(policy.fallback, 'The default')
  return issues
}

/** A name for an unnamed step, from the people in it: "Sarah Kim", "Priya Nair or Raj Patel", "Linda Park and 2 others". */
export function stepName(approvers: string[], mode: ApprovalMode, nameOf: (id: string) => string | undefined): string {
  const names = approvers.map((a) => (a === DOCUMENT_OWNER ? 'SOP owner' : nameOf(a) ?? 'Someone'))
  const joiner = mode === 'any' ? 'or' : 'and'
  if (names.length <= 2) return names.join(` ${joiner} `)
  return `${names[0]} ${joiner} ${names.length - 1} others`
}

/**
 * Which rule decides for this change (null: the default), why each rule did or didn't apply,
 * and the approval stages to create. With a directory, people who can't approve are dropped and
 * the policy's settings (self-approval, empty steps) are applied, exactly as the server does.
 */
export function explain(policy: ApprovalPolicy, ctx: RoutingContext, dir: Directory = {}): Routing {
  const settings = policy.settings ?? DEFAULT_SETTINGS
  const name = (id: string) => dir.nameOf?.(id) ?? 'Someone'

  // Which rule decides, and why the others didn't
  let rule: ApprovalRule | null = null
  const checks: RuleCheck[] = []
  for (const r of policy.rules) {
    if (rule) {
      checks.push({ ruleId: r.id, status: 'not_checked', reason: 'An earlier rule already matched' })
      continue
    }
    if (!r.conditions.length) {
      checks.push({ ruleId: r.id, status: 'skipped', reason: 'It has no conditions' })
      continue
    }
    if (ruleMatches(r, ctx)) {
      rule = r
      const hits = r.conditions.filter((c) => matchCondition(c, ctx))
      checks.push({ ruleId: r.id, status: 'matched', reason: (r.match === 'any' ? hits.slice(0, 1) : hits).map((c) => conditionReason(c, ctx, dir)).join(', and ') })
    } else {
      const miss = r.conditions.find((c) => !matchCondition(c, ctx))!
      checks.push({ ruleId: r.id, status: 'skipped', reason: r.match === 'any' && r.conditions.length > 1 ? 'None of its conditions match' : conditionReason(miss, ctx, dir) })
    }
  }
  checks.push(rule
    ? { ruleId: null, status: 'not_checked', reason: 'An earlier rule already matched' }
    : { ruleId: null, status: 'matched', reason: policy.rules.length ? 'No rule matched' : 'There are no rules, so every change uses the default' })

  // Who is asked at each step
  const blockSelf = settings.selfApproval === 'block' && !!ctx.proposerId
  const usable = (a: string) => (!dir.canApprove || dir.canApprove.has(a)) && !(blockSelf && a === ctx.proposerId)
  const asked = new Set<string>()
  const stages: Stage[] = []
  for (const s of rule ? rule.steps : policy.fallback) {
    const resolved = [...new Set(s.approvers.map((a) => (a === DOCUMENT_OWNER ? ctx.documentOwnerId ?? null : a)))]
    // Someone already asked in an earlier step isn't asked twice; that step has them covered
    if (resolved.length && resolved.every((a) => !!a && asked.has(a))) continue
    const fresh = resolved.filter((a): a is string => !!a && !asked.has(a))
    let approvers = fresh.filter(usable)
    let mode = s.mode
    const notes: string[] = []
    if (blockSelf && fresh.includes(ctx.proposerId!)) notes.push(`${name(ctx.proposerId!)} proposed it, so they can’t approve it`)
    if (s.approvers.includes(DOCUMENT_OWNER) && !ctx.documentOwnerId) notes.push('This SOP has no owner')
    if (!approvers.length) {
      const admins = settings.emptyStep === 'admins' ? (dir.admins ?? []).filter((a) => usable(a) && !asked.has(a)) : []
      if (!admins.length) continue
      approvers = admins
      mode = 'any'
      notes.push('Nobody on this step can approve, so an admin is asked instead')
    }
    approvers.forEach((a) => asked.add(a))
    const label = (s.label.trim() || (dir.nameOf ? stepName(s.approvers, s.mode, dir.nameOf) : '') || `Step ${stages.length + 1}`).slice(0, 80)
    stages.push({ stepId: s.id, label, mode, approvers, ...(notes.length ? { note: notes.join('. ') } : {}) })
  }
  return { rule, stages, checks }
}

export const route = (policy: ApprovalPolicy, ctx: RoutingContext, dir: Directory = {}): Stage[] => explain(policy, ctx, dir).stages

// ── overlapping rules ─────────────────────────────────────────────────────────────────────
// A change has one SOP, one source and one type, but can affect many teams and mention many words.
const SINGLE: ConditionField[] = ['document', 'source', 'change_type']
/** A rule as alternatives, each a set of conditions that must all hold. */
const alternatives = (r: ApprovalRule): Condition[][] => (r.match === 'any' ? r.conditions.map((c) => [c]) : [r.conditions])
function satisfiable(cs: Condition[]): boolean {
  return SINGLE.every((f) => {
    const sets = cs.filter((c) => c.field === f).map((c) => new Set(c.values))
    if (!sets.length) return true
    return [...sets[0]!].some((v) => sets.every((s) => s.has(v)))
  })
}
/** Every change meeting all of `a` also meets all of `b`. */
function implies(a: Condition[], b: Condition[]): boolean {
  return b.every((cb) => a.some((ca) => ca.field === cb.field && (ca.field === 'confidence_below'
    ? Number(ca.values[0]) <= Number(cb.values[0])
    : ca.values.every((v) => cb.values.some((w) => lower(w) === lower(v))))))
}
function example(cs: Condition[], dir: Directory): string {
  const of = (f: ConditionField) => cs.filter((c) => c.field === f)
  const common = (f: ConditionField) => {
    const list = of(f)
    return list.length ? list[0]!.values.find((v) => list.every((c) => c.values.includes(v))) : undefined
  }
  const parts: string[] = []
  const doc = common('document')
  if (doc) parts.push(`to ${dir.documentTitle?.(doc) ?? 'that SOP'}`)
  const teams = [...new Map(of('team').map((c) => [lower(c.values[0]!), c.values[0]!])).values()]
  if (teams.length) parts.push(`affecting ${and(teams)}`)
  const type = common('change_type')
  if (type) parts.push(`that’s a ${typeLabel(type).toLowerCase()}`)
  const src = common('source')
  if (src) parts.push(`from ${SOURCE_NOUN[src as ChangeSource] ?? src}`)
  const words = [...new Set(of('keyword').map((c) => c.values[0]!))]
  if (words.length) parts.push(`mentioning ${and(quoted(words))}`)
  const conf = of('confidence_below')
  if (conf.length) parts.push(`that Sopee is under ${pct(Math.min(...conf.map((c) => Number(c.values[0]))))} sure of`)
  return `a change ${parts.join(' ')}`.trim()
}

/**
 * Pairs of rules where a later rule loses changes to an earlier one, because the first match
 * wins: "never" (every change it matches goes to the earlier rule), "some" (changes that match
 * both go to the earlier rule) or "impossible" (its own conditions contradict each other).
 */
export function overlaps(policy: ApprovalPolicy, dir: Directory = {}): OverlapWarning[] {
  const usable = (r: ApprovalRule) => r.conditions.length > 0 && r.conditions.every((c) => c.values.some((v) => v.trim()))
  const out: OverlapWarning[] = []
  policy.rules.forEach((later, j) => {
    if (!usable(later)) return
    const mine = alternatives(later).filter(satisfiable)
    if (!mine.length) return void out.push({ ruleId: later.id, otherId: later.id, kind: 'impossible' })
    for (const earlier of policy.rules.slice(0, j)) {
      if (!usable(earlier)) continue
      const theirs = alternatives(earlier).filter(satisfiable)
      if (!theirs.length) continue
      if (mine.every((l) => theirs.some((e) => implies(l, e)))) {
        out.push({ ruleId: later.id, otherId: earlier.id, kind: 'never' })
        return
      }
      const both = mine.flatMap((l) => theirs.map((e) => [...e, ...l])).find(satisfiable)
      if (both) out.push({ ruleId: later.id, otherId: earlier.id, kind: 'some', example: example(both, dir) })
    }
  })
  return out
}

export const newId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}`

// ── renaming a team (a department rename, mirrored in unsaved edits) ─────────────────────────
// The database renames the team everywhere it's stored (rename_department); these do the same to
// a copy someone is still editing, so saving it doesn't put the old name back. Names match the way
// rules match them: trimmed and case-insensitive. A repeat the rename creates is dropped.
const teamKey = (s: string) => s.trim().toLowerCase()

/** The list with one team renamed, or the same list when it doesn't name that team */
export function renameTeamIn(list: string[], from: string, to: string): string[] {
  const old = teamKey(from)
  if (!list.some((v) => teamKey(v) === old)) return list
  const out: string[] = []
  const seen = new Set<string>()
  for (const v of list.map((v) => (teamKey(v) === old ? to : v))) {
    if (seen.has(teamKey(v))) continue
    seen.add(teamKey(v))
    out.push(v)
  }
  return out
}

/** The policy with a team renamed in its team conditions. Rule names are the workspace's own words, so they stay. */
export function renameTeamInPolicy(policy: ApprovalPolicy, from: string, to: string): ApprovalPolicy {
  let changed = false
  const rules = policy.rules.map((r) => {
    const conditions = r.conditions.map((c) => {
      if (c.field !== 'team') return c
      const values = renameTeamIn(c.values, from, to)
      if (values === c.values) return c
      changed = true
      return { ...c, values }
    })
    return conditions.some((c, i) => c !== r.conditions[i]) ? { ...r, conditions } : r
  })
  return changed ? { ...policy, rules } : policy
}

export function defaultPolicy(): ApprovalPolicy {
  return { version: 2, rules: [], fallback: [{ id: 'owner', label: 'SOP owner', mode: 'all', approvers: [DOCUMENT_OWNER] }], settings: { ...DEFAULT_SETTINGS } }
}

// ── parsing untrusted JSON (database, requests) ────────────────────────────────────────────
const FIELDS = new Set<ConditionField>(['team', 'document', 'change_type', 'keyword', 'source', 'confidence_below'])
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
const strs = (v: unknown, max = 50) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 200)).slice(0, max) : [])

function parseStep(v: any): ApprovalStep | null {
  if (!v || typeof v !== 'object') return null
  if (v.mode !== 'all' && v.mode !== 'any') return null
  return { id: str(v.id, 40) || newId('step'), label: str(v.label, 80), mode: v.mode, approvers: [...new Set(strs(v.approvers))] }
}
function parseSettings(v: any): ApprovalSettings {
  return {
    selfApproval: v?.selfApproval === 'allow' ? 'allow' : DEFAULT_SETTINGS.selfApproval,
    emptyStep: v?.emptyStep === 'skip' ? 'skip' : DEFAULT_SETTINGS.emptyStep,
  }
}

/** A stored policy, or a policy converted from the earlier graph format, or null if unreadable. */
export function parsePolicy(value: unknown): ApprovalPolicy | null {
  if (!value || typeof value !== 'object') return null
  const v = value as any
  if (v.version === 2 && Array.isArray(v.rules) && Array.isArray(v.fallback)) {
    const fallback = v.fallback.map(parseStep)
    if (fallback.some((s: unknown) => !s)) return null
    const rules: ApprovalRule[] = []
    for (const r of v.rules.slice(0, 100)) {
      if (!r || typeof r !== 'object' || !Array.isArray(r.conditions) || !Array.isArray(r.steps)) return null
      const conditions: Condition[] = []
      for (const c of r.conditions.slice(0, 20)) {
        if (!c || !FIELDS.has(c.field)) return null
        conditions.push({ id: str(c.id, 40) || newId('cond'), field: c.field, values: strs(c.values) })
      }
      const steps = r.steps.slice(0, 20).map(parseStep)
      if (steps.some((s: unknown) => !s)) return null
      rules.push({ id: str(r.id, 40) || newId('rule'), name: str(r.name, 80), match: r.match === 'any' ? 'any' : 'all', conditions, steps })
    }
    return { version: 2, rules, fallback, settings: parseSettings(v.settings) }
  }
  if (Array.isArray(v.nodes)) return fromGraph(v)
  return null
}

/**
 * Converts the earlier canvas format: each path from start to publish becomes a rule built from
 * the "yes" answers on it; a path with no "yes" answers becomes the default.
 */
function fromGraph(g: { nodes: any[]; edges: any[] }): ApprovalPolicy | null {
  const byId = new Map(g.nodes.map((n) => [n.id, n]))
  const start = g.nodes.find((n) => n.type === 'trigger')
  if (!start) return null
  const paths: { yes: Condition[]; steps: ApprovalStep[] }[] = []
  const walk = (id: string, yes: Condition[], steps: ApprovalStep[], seen: Set<string>) => {
    const n = byId.get(id)
    if (!n || seen.has(id) || paths.length > 50) return
    if (n.type === 'publish') return void paths.push({ yes, steps })
    const next = new Set(seen).add(id)
    const out = g.edges.filter((e) => e.source === id)
    if (n.type === 'condition') {
      const cond: Condition = { id: `cond_${n.id}`, field: FIELDS.has(n.data?.field) ? n.data.field : 'team', values: [String(n.data?.value ?? '')].filter(Boolean) }
      for (const e of out) walk(e.target, e.sourceHandle === 'yes' ? [...yes, cond] : yes, steps, next)
      return
    }
    const step = n.type === 'approval' ? parseStep({ id: n.id, label: n.data?.label, mode: n.data?.mode, approvers: n.data?.approvers }) : null
    for (const e of out) walk(e.target, yes, step ? [...steps, step] : steps, next)
  }
  walk(start.id, [], [], new Set())
  const fallback = paths.find((p) => !p.yes.length)?.steps ?? defaultPolicy().fallback
  const rules = paths.filter((p) => p.yes.length).sort((a, b) => b.yes.length - a.yes.length)
    .map((p, i): ApprovalRule => {
      const c = p.yes[0]!
      const name = c.field === 'team' ? `${or(c.values)} changes` : c.field === 'keyword' ? `Mentions ${or(c.values)}` : `Rule ${i + 1}`
      return { id: `rule_${p.yes.map((x) => x.id).join('_')}`.slice(0, 40), name, match: 'all', conditions: p.yes, steps: p.steps }
    })
  return { version: 2, rules, fallback, settings: { ...DEFAULT_SETTINGS } }
}

/**
 * The policy in force for a workspace. Earlier versions stored a separate workflow per SOP;
 * any such rows become leading "SOP is …" rules until the rules are next saved (which removes them).
 */
export function effectivePolicy(rows: { document_id: string | null; name?: string | null; graph: unknown }[]): ApprovalPolicy {
  const base = parsePolicy(rows.find((r) => r.document_id === null)?.graph) ?? defaultPolicy()
  const legacy = rows.filter((r) => r.document_id).flatMap((r): ApprovalRule[] => {
    const p = parsePolicy(r.graph)
    if (!p) return []
    return [{ id: `sop_${r.document_id}`, name: (r.name ?? '').replace(/ workflow$/i, '') || 'SOP rule', match: 'all', conditions: [{ id: `cond_${r.document_id}`, field: 'document', values: [r.document_id!] }], steps: p.fallback }]
  })
  return { ...base, rules: [...legacy, ...base.rules] }
}
