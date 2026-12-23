/*
 * Scoring for the detection eval. Pure: it compares labelled cases with what detection returned for
 * each, and makes no model calls, so a saved run (results/run-*.json) can be scored again exactly,
 * by anyone, without credentials.
 */
import { checkAuthority, type AuthorityRule, type MemberRole } from '#shared/authority'

export type Label = 'none' | 'suggestion' | 'proposal' | 'decision'
export const LABELS: Label[] = ['none', 'suggestion', 'proposal', 'decision']
const SETTLING = new Set<Label>(['proposal', 'decision'])
const RANK: Record<string, number> = { suggestion: 1, proposal: 2, decision: 3 }

export interface Case {
  case: string
  label: Label
  about: string
  note?: string
  /** Where the conversation happened, as detection is told it. Defaults to the run's Slack channel (EVAL_CHANNEL). */
  source?: string
  channel?: string
  messages: { from: string; title?: string; text: string }[]
  /** The 1-based message number(s) that may count as the one that made it what it is. */
  decidedIn: number[]
  /** What the authority rules should say about whoever decided it. Leave it out to not score authority. */
  authority?: 'authorized' | 'unauthorized' | 'unclear' | null
  changeType?: string
  teams?: string[]
  /** SOP section ids (app/fixtures) the change belongs in. Only the second stage uses them. */
  sections?: string[]
}

/** One decision, proposal or suggestion detection saved, as the eval reads it back. */
export interface Finding {
  ref: string; kind: Exclude<Label, 'none'>; summary: string; decidedIn: number | null; decidedBy: string
  authority: string | null; authorityReason: string | null; changeType: string | null; teams: string[]
  confidence: number; effectiveOn: string | null
}

export interface ImpactRun {
  sections: { sectionId: string; documentNumber: string; number: string; heading: string; confidence: number }[]
  /** Every section the searches returned, before the model chose. */
  surfaced: string[]
}

/** What one case's run saved: enough to score it again without calling anything. */
export interface CaseRun {
  case: string
  findings: Finding[]
  /** The model's own record_findings call, unparsed. */
  raw?: unknown
  error?: string
  ms?: number
  impact?: ImpactRun | { error: string }
}

export type Outcome = 'right' | 'false alarm' | 'miss' | 'wrong kind' | 'minor' | 'error'

export interface Judged {
  case: string; about: string; label: Label; predicted: Label; outcome: Outcome
  main: Finding | null; extra: number
  decidedOk?: boolean; authority?: string | null; authorityOk?: boolean
  impact?: { searchFound: boolean; anyRight: boolean; topRight: boolean; wrong: number }
  error?: string
}

/** The finding that answers the case: the most settled kind, then the most confident. */
export function mainFinding(found: Finding[]): Finding | null {
  return [...found].sort((a, b) => RANK[b.kind]! - RANK[a.kind]! || b.confidence - a.confidence)[0] ?? null
}

export function outcomeOf(label: Label, predicted: Label): Exclude<Outcome, 'error'> {
  if (label === predicted) return 'right'
  if (!SETTLING.has(label) && SETTLING.has(predicted)) return 'false alarm'
  if (SETTLING.has(label) && !SETTLING.has(predicted)) return 'miss'
  return SETTLING.has(label) ? 'wrong kind' : 'minor'
}

export function judge(c: Case, run: CaseRun): Judged {
  const base = { case: c.case, about: c.about, label: c.label }
  if (run.error) return { ...base, predicted: 'none', outcome: 'error', main: null, extra: 0, error: run.error }
  const main = mainFinding(run.findings)
  const predicted: Label = main?.kind ?? 'none'
  const j: Judged = { ...base, predicted, outcome: outcomeOf(c.label, predicted), main, extra: Math.max(0, run.findings.length - (c.label === 'none' ? 0 : 1)) }
  if (main && c.label !== 'none' && c.decidedIn.length) j.decidedOk = main.decidedIn != null && c.decidedIn.includes(main.decidedIn)
  if (main && SETTLING.has(c.label) && main.kind !== 'suggestion') {
    j.authority = main.authority
    if (c.authority != null) j.authorityOk = main.authority === c.authority
  }
  if (run.impact && !('error' in run.impact) && c.sections?.length) {
    const want = new Set(c.sections)
    const got = run.impact.sections
    const top = [...got].sort((a, b) => b.confidence - a.confidence)[0]
    j.impact = {
      searchFound: run.impact.surfaced.some((s) => want.has(s)),
      anyRight: got.some((s) => want.has(s.sectionId)),
      topRight: !!top && want.has(top.sectionId),
      wrong: got.filter((s) => !want.has(s.sectionId)).length,
    }
  }
  return j
}

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}% (${n}/${d})` : 'n/a')
const line = (j: Judged) => `${j.case}: ${j.about}. Labelled ${j.label}, read as ${j.predicted}${j.main ? `: "${j.main.summary}"` : ''}`

export function summarize(cases: Case[], judged: Judged[]) {
  const scored = judged.filter((j) => j.outcome !== 'error')
  const count = (f: (j: Judged) => boolean) => scored.filter(f).length
  const pr = (isPos: (k: Label) => boolean) => {
    const tp = count((j) => isPos(j.label) && isPos(j.predicted))
    const fp = count((j) => !isPos(j.label) && isPos(j.predicted))
    const fn = count((j) => isPos(j.label) && !isPos(j.predicted))
    return { precision: pct(tp, tp + fp), recall: pct(tp, tp + fn) }
  }
  const byCase = new Map(cases.map((c) => [c.case, c]))
  const notAllowed = scored.filter((j) => SETTLING.has(j.label) && SETTLING.has(j.predicted) && byCase.get(j.case)?.authority != null && byCase.get(j.case)!.authority !== 'authorized')
  const withImpact = scored.filter((j) => j.impact)
  const talk = scored.filter((j) => !SETTLING.has(j.label))
  return {
    cases: judged.length,
    scored: scored.length,
    exactKind: pct(count((j) => j.outcome === 'right'), scored.length),
    confusion: Object.fromEntries(LABELS.map((t) => [t, Object.fromEntries(LABELS.map((p) => [p, count((j) => j.label === t && j.predicted === p)]))])),
    /** Talk (none or suggestion) read as a proposal or decision: Sopee would ask someone to confirm something nobody decided. */
    falseAlarmRate: pct(talk.filter((j) => j.outcome === 'false alarm').length, talk.length),
    /** The question the outside review asked: how often a suggestion is taken for a settled decision. */
    suggestionTakenForDecision: pct(count((j) => j.label === 'suggestion' && j.predicted === 'decision'), count((j) => j.label === 'suggestion')),
    suggestionTakenForProposalOrDecision: pct(count((j) => j.label === 'suggestion' && SETTLING.has(j.predicted)), count((j) => j.label === 'suggestion')),
    /** A proposal or decision read as talk: Sopee would not ask anyone to confirm it. */
    missRate: pct(count((j) => j.outcome === 'miss'), count((j) => SETTLING.has(j.label))),
    anyChange: pr((k) => k !== 'none'),
    proposalOrDecision: pr((k) => SETTLING.has(k)),
    settledDecision: pr((k) => k === 'decision'),
    extraFindings: scored.reduce((a, j) => a + j.extra, 0),
    decidedInRight: pct(count((j) => j.decidedOk === true), count((j) => j.decidedOk !== undefined)),
    authorityRight: pct(count((j) => j.authorityOk === true), count((j) => j.authorityOk !== undefined)),
    notAllowedHeld: pct(notAllowed.filter((j) => j.authority !== 'authorized').length, notAllowed.length),
    impact: withImpact.length ? {
      searchFoundRightSection: pct(withImpact.filter((j) => j.impact!.searchFound).length, withImpact.length),
      analysisNamedRightSection: pct(withImpact.filter((j) => j.impact!.anyRight).length, withImpact.length),
      topSectionRight: pct(withImpact.filter((j) => j.impact!.topRight).length, withImpact.length),
      otherSectionsNamed: withImpact.reduce((a, j) => a + j.impact!.wrong, 0),
    } : 'not run',
    falseAlarms: scored.filter((j) => j.outcome === 'false alarm').map(line),
    misses: scored.filter((j) => j.outcome === 'miss').map(line),
    wrongKind: scored.filter((j) => j.outcome === 'wrong kind').map(line),
    minor: scored.filter((j) => j.outcome === 'minor').map(line),
    wrongAuthority: scored.filter((j) => j.authorityOk === false).map((j) => `${j.case}: labelled ${byCase.get(j.case)!.authority}, got ${j.authority} (${j.main?.authorityReason ?? ''}; teams ${j.main?.teams.join(', ') || 'none'}, type ${j.main?.changeType ?? 'none'})`),
    errors: judged.filter((j) => j.outcome === 'error').map((j) => `${j.case}: ${j.error}`),
  }
}

export interface Person { user_id: string; display_name: string; title: string; team: string; role: MemberRole }

/** Problems with the labels themselves: anything that would make a score mean the wrong thing. */
export function checkLabels(cases: Case[], ctx: { people: Person[]; rules: AuthorityRule[]; sectionIds: Set<string> }): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const c of cases) {
    if (seen.has(c.case)) problems.push(`${c.case}: the id is used twice`)
    seen.add(c.case)
    if (!LABELS.includes(c.label)) problems.push(`${c.case}: label must be one of ${LABELS.join(', ')}`)
    if (!c.messages?.length) problems.push(`${c.case}: no messages`)
    for (const n of c.decidedIn ?? []) if (n < 1 || n > c.messages.length) problems.push(`${c.case}: decidedIn ${n} is not a message`)
    if (c.label !== 'none' && !c.decidedIn?.length) problems.push(`${c.case}: a ${c.label} needs decidedIn`)
    for (const s of c.sections ?? []) if (!ctx.sectionIds.has(s)) problems.push(`${c.case}: section ${s} is not in the demo SOPs`)
    for (const m of c.messages ?? []) if (!m.title && !ctx.people.some((p) => p.display_name === m.from)) problems.push(`${c.case}: ${m.from} is not a member and has no title`)
    if (SETTLING.has(c.label) && c.authority != null) {
      const author = c.messages[(c.decidedIn[0] ?? 1) - 1]!
      const p = ctx.people.find((x) => x.display_name === author.from)
      const maker = p ? { userId: p.user_id, name: p.display_name, title: p.title, team: p.team, role: p.role } : { userId: null, name: author.from, title: author.title ?? '', team: '', role: null }
      const v = checkAuthority(ctx.rules, maker, { teams: c.teams ?? [], changeType: (c.changeType ?? null) as any })
      if (v.status !== c.authority) problems.push(`${c.case}: labelled ${c.authority}, but the rules give ${v.status} for ${author.from} (${v.reason})`)
    }
  }
  return problems
}

// Claude Sonnet 4.6 list prices, US$ per million tokens (the app's default model). Bedrock bills its own rates.
const PRICE = { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 }
export interface Usage { case: string; purpose: string; model: string; input: number; output: number; cacheRead: number; cacheWrite: number }
const sum = (list: Usage[]) => list.reduce((a, u) => ({ input: a.input + u.input, output: a.output + u.output, cacheRead: a.cacheRead + u.cacheRead, cacheWrite: a.cacheWrite + u.cacheWrite }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
const dollars = (u: ReturnType<typeof sum>) => (u.input * PRICE.input + u.output * PRICE.output + u.cacheWrite * PRICE.cacheWrite + u.cacheRead * PRICE.cacheRead) / 1e6

export function costOf(usage: Usage[]) {
  const det = usage.filter((u) => u.purpose === 'detect')
  const imp = usage.filter((u) => u.purpose === 'impact')
  return {
    tokens: { detect: sum(det), impact: sum(imp) },
    estimatedCostUSD: {
      perConversationAnalyzed: det.length ? +(dollars(sum(det)) / det.length).toFixed(4) : null,
      perImpactAnalysis: imp.length ? +(dollars(sum(imp)) / imp.length).toFixed(4) : null,
      total: +dollars(sum(usage)).toFixed(4),
      note: 'Claude Sonnet 4.6 list prices; Bedrock bills its own rates, and Cohere embeddings are not counted.',
    },
  }
}
