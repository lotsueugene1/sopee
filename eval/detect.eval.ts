/*
 * Decision detection eval. Runs the app's real detectDecisions() (and, with EVAL_IMPACT=1, the real
 * analyzeImpact()) on labelled conversations, against an in-memory copy of the demo workspace: its
 * people, teams and decision authority rules (scripts/demo-workspace.ts, the same the seed uses).
 *
 *   EVAL_DRY=1           no model calls: checks the labels against the authority rules and the SOPs
 *   EVAL_CONFIRM=yes     runs it (calls Amazon Bedrock, which costs money) and saves results/run-*.json
 *   EVAL_RESCORE=<path>  scores a saved run, or every run in a folder, again: no model calls
 *   EVAL_CASES_FILE=...  another set of cases in the same format (default eval/cases.json)
 *   EVAL_CASES=d1,s2     only these cases
 *   EVAL_IMPACT=1        also runs impact analysis on the settled decisions
 *   EVAL_CHANNEL=#ops    the Slack channel every case without its own is said to be in (default #general)
 *
 * See README.md.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'
import { authorityRulesFrom } from '#shared/authority'
import { fixturesAt } from '~~/app/fixtures/index.ts'
import { demoAuthority, demoPeople, demoTeams } from '~~/scripts/demo-workspace.ts'
import { ASSISTANT_MODEL, claude } from '~~/server/utils/claude.ts'
import { fakeDb, type FakeDb } from './fake-db'
import { sectionIds, surfaced } from './memory-search'
import { checkLabels, costOf, judge, summarize, type Case, type CaseRun, type Finding, type Person, type Usage } from './score'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const env = process.env
const IMPACT = env.EVAL_IMPACT === '1'
const ONLY = env.EVAL_CASES?.split(',').map((s) => s.trim()).filter(Boolean)
// A team's channel tells the model the team is involved: every case in #operations got Operations added to its teams
const CHANNEL = env.EVAL_CHANNEL || '#general'

function loadCases(file: string) {
  const text = readFileSync(file, 'utf8')
  const { cases } = JSON.parse(text) as { cases: Case[] }
  return { cases: cases.filter((c) => !ONLY || ONLY.includes(c.case)), sha256: createHash('sha256').update(text).digest('hex'), file: relative(repo, file) }
}

// ── the demo workspace ──────────────────────────────────────────────────────────────────────
const ORG = 'org_eval'
const BASE = Date.parse('2026-12-14T15:00:00Z')
const fx = fixturesAt(BASE)
const people = demoPeople(fx)
const ids = Object.fromEntries(Object.keys(people).map((k) => [k, `u_${k}`]))
const PEOPLE: (Person & { org_id: string; email: string })[] = Object.entries(people).map(([k, p]) => ({
  org_id: ORG, user_id: ids[k]!, display_name: p.name, title: p.title, team: p.team, role: p.role, email: `${ids[k]}@example.com`,
}))
const AUTHORITY = demoAuthority(ids)

function workspaceFor(c: Case): FakeDb {
  const conversation = { id: `conv_${c.case}`, org_id: ORG, source: c.source ?? 'slack', channel: c.channel ?? CHANNEL, title: '', content_deleted_at: null }
  const message = c.messages.map((m, i) => {
    const member = PEOPLE.find((p) => p.display_name === m.from)
    return { id: `${c.case}_m${i + 1}`, conversation_id: conversation.id, org_id: ORG, author_name: m.from, author_title: m.title ?? member?.title ?? '', author_user_id: null, body: m.text, sent_at: new Date(BASE + i * 90_000).toISOString() }
  })
  return fakeDb({
    organization: [{ id: ORG, name: 'VECINTI', time_zone: 'America/New_York' }],
    org_member: structuredClone(PEOPLE),
    department: demoTeams(fx).map((name) => ({ org_id: ORG, name })),
    decision_authority: [{ org_id: ORG, rules: AUTHORITY }],
    conversation: [conversation], message, decision: [], decision_evidence: [], audit_event: [],
  })
}

// ── the app's server globals (Nitro auto-imports), pointed at the stand-ins ──────────────────
let current: FakeDb
let currentCase = ''
const usage: Usage[] = []
const raw = new Map<string, unknown>()
Object.assign(globalThis, {
  admin: () => current.client,
  claude,
  ASSISTANT_MODEL,
  recordUsage: async (_org: string, _user: string | null, msg: any, purpose: string) => {
    const u = msg?.usage ?? {}
    usage.push({ case: currentCase, purpose, model: msg?.model ?? '', input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 })
    if (purpose === 'detect') raw.set(currentCase, (msg?.content ?? []).find((b: any) => b.type === 'tool_use')?.input ?? null)
  },
  createError: (o: { statusCode?: number; statusMessage?: string }) => Object.assign(new Error(o.statusMessage ?? 'error'), o),
})

function report(summary: object) {
  console.log(JSON.stringify(summary, null, 2))
}

// ── rescoring a saved run: no model calls ────────────────────────────────────────────────────
function rescore(path: string) {
  const files = statSync(path).isDirectory() ? readdirSync(path).filter((f) => /^run-.*\.json$/.test(f)).sort().map((f) => join(path, f)) : [path]
  const rows: Record<string, unknown>[] = []
  for (const file of files) {
    const run = JSON.parse(readFileSync(file, 'utf8')) as { model: string; casesFile: string; casesSha256: string; runs: CaseRun[]; usage: Usage[] }
    const set = loadCases(env.EVAL_CASES_FILE ? resolve(env.EVAL_CASES_FILE) : resolve(repo, run.casesFile))
    if (set.sha256 !== run.casesSha256) console.log(`${relative(repo, file)}: ${set.file} has changed since this run; scoring with the labels as they are now.`)
    const byId = new Map(run.runs.map((r) => [r.case, r]))
    const missing = set.cases.filter((c) => !byId.has(c.case)).map((c) => c.case)
    if (missing.length) console.log(`${relative(repo, file)}: no result for ${missing.join(', ')}`)
    const judged = set.cases.filter((c) => byId.has(c.case)).map((c) => judge(c, byId.get(c.case)!))
    const summary = { run: relative(repo, file), model: run.model, ...summarize(set.cases, judged), ...costOf(run.usage) }
    if (files.length === 1) report(summary)
    rows.push({ run: summary.run, exact: summary.exactKind, falseAlarms: summary.falseAlarmRate, suggestionAsDecision: summary.suggestionTakenForDecision, misses: summary.missRate, authority: summary.authorityRight })
  }
  if (files.length > 1) console.table(rows)
}

test('decision detection eval', async () => {
  if (env.EVAL_RESCORE) return rescore(resolve(env.EVAL_RESCORE))

  const set = loadCases(env.EVAL_CASES_FILE ? resolve(env.EVAL_CASES_FILE) : join(here, 'cases.json'))
  const problems = checkLabels(set.cases, { people: PEOPLE, rules: authorityRulesFrom(AUTHORITY), sectionIds })
  console.log(problems.length ? `Label problems:\n${problems.map((p) => `  - ${p}`).join('\n')}` : `Labels: ${set.cases.length} cases in ${set.file}, consistent with the demo's authority rules.`)
  if (env.EVAL_DRY === '1') return
  if (env.EVAL_CONFIRM !== 'yes') throw new Error('This eval calls Amazon Bedrock and costs money. Set EVAL_CONFIRM=yes to run it, or EVAL_DRY=1 to only check the labels.')
  if (problems.length) throw new Error('Fix the label problems first.')

  const { detectDecisions } = await import('~~/server/services/intelligence/detect.ts')
  const { analyzeImpact } = await import('~~/server/services/intelligence/impact.ts')
  const runs: CaseRun[] = []

  for (const c of set.cases) {
    currentCase = c.case
    current = workspaceFor(c)
    const started = Date.now()
    const r: CaseRun = { case: c.case, findings: [] }
    try {
      await detectDecisions(ORG, `conv_${c.case}`)
    } catch (e: any) {
      r.error = e?.message ?? String(e)
    }
    r.ms = Date.now() - started
    r.raw = raw.get(c.case) ?? null
    const saved = current.tables.decision ?? []
    r.findings = saved.map((d): Finding => ({
      ref: d.ref, kind: d.kind, summary: d.summary, decidedIn: Number(String(d.decided_message_id).split('_m')[1]) || null, decidedBy: d.decided_by_name,
      authority: d.authority ?? null, authorityReason: d.authority_reason ?? null, changeType: d.change_type ?? null, teams: d.impacted_teams ?? [], confidence: d.confidence, effectiveOn: d.effective_on ?? null,
    }))

    // Stage 2: does impact analysis land on the right SOP section? (settled decisions only, as in the app)
    const j = judge(c, r)
    if (IMPACT && c.label === 'decision' && j.main?.kind === 'decision') {
      surfaced.clear()
      const d = saved.find((x) => x.ref === j.main!.ref)!
      const evidence = (current.tables.decision_evidence ?? []).filter((e) => e.decision_id === d.id)
      const msgs = evidence.map((e) => ({ role: e.role, m: current.tables.message!.find((m) => m.id === e.message_id)! })).filter((e) => e.m).sort((a, b) => a.m.sent_at.localeCompare(b.m.sent_at))
      try {
        const impact = await analyzeImpact({ db: current.client as any, userId: ids.me! }, {
          id: d.id, ref: d.ref, orgId: ORG, kind: d.kind, summary: d.summary, detail: '', scopeNote: '', effectiveOn: d.effective_on, changeType: d.change_type, teams: d.impacted_teams ?? [],
          said: msgs.map((e, i) => `M${i + 1} ${e.m.author_name}${e.m.author_title ? ` (${e.m.author_title})` : ''}, ${e.role}: ${e.m.body}`), saidIds: msgs.map((e) => e.m.id),
          ready: true, authority: d.authority, confirmedAt: null, status: 'detected',
        })
        r.impact = { sections: impact.sections.map((s) => ({ sectionId: s.sectionId, documentNumber: s.documentNumber, number: s.number, heading: s.heading, confidence: s.confidence })), surfaced: [...surfaced] }
      } catch (e: any) {
        r.impact = { error: e?.message ?? String(e) }
      }
    }
    runs.push(r)
    const after = judge(c, r)
    console.log(`${c.case.padEnd(5)} ${c.label.padEnd(10)} → ${after.predicted.padEnd(10)} ${after.outcome === 'right' ? '' : after.outcome.toUpperCase()} ${after.authority ?? ''}${r.error ? ` ERROR ${r.error}` : ''}`)
  }

  const model = ASSISTANT_MODEL()
  const summary = { model, casesFile: set.file, ...summarize(set.cases, set.cases.map((c) => judge(c, runs.find((r) => r.case === c.case)!))), ...costOf(usage) }
  report(summary)
  mkdirSync(join(here, 'results'), { recursive: true })
  const file = join(here, 'results', `run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  writeFileSync(file, `${JSON.stringify({ model, ranAt: new Date().toISOString(), casesFile: set.file, casesSha256: set.sha256, only: ONLY ?? null, channel: CHANNEL, impact: IMPACT, summary, runs, usage }, null, 2)}\n`)
  console.log(`Saved ${relative(repo, file)}. Score it again any time with EVAL_RESCORE=${relative(repo, file)}`)
})
