import { describe, expect, it } from 'vitest'
import { judge, outcomeOf, summarize, type Case, type CaseRun, type Finding } from '../../eval/score'

const finding = (kind: Finding['kind'], over: Partial<Finding> = {}): Finding => ({
  ref: 'DEC-1', kind, summary: 'Refunds up to $100 need no photo', decidedIn: 2, decidedBy: 'James Chen',
  authority: 'authorized', authorityReason: null, changeType: 'policy', teams: ['Support'], confidence: 0.9, effectiveOn: null, ...over,
})
const kase = (id: string, label: Case['label'], over: Partial<Case> = {}): Case => ({
  case: id, label, about: id, messages: [{ from: 'Sarah Kim', text: 'a' }, { from: 'James Chen', text: 'b' }], decidedIn: label === 'none' ? [] : [2], ...over,
})
const run = (id: string, findings: Finding[], over: Partial<CaseRun> = {}): CaseRun => ({ case: id, findings, ...over })

describe('eval scoring', () => {
  it('names what went wrong', () => {
    expect(outcomeOf('suggestion', 'decision')).toBe('false alarm')
    expect(outcomeOf('none', 'proposal')).toBe('false alarm')
    expect(outcomeOf('decision', 'suggestion')).toBe('miss')
    expect(outcomeOf('proposal', 'decision')).toBe('wrong kind')
    expect(outcomeOf('none', 'suggestion')).toBe('minor')
    expect(outcomeOf('decision', 'decision')).toBe('right')
  })

  it('answers with the most settled finding, and counts the rest as extra', () => {
    const j = judge(kase('d1', 'decision', { authority: 'unauthorized' }), run('d1', [finding('suggestion', { confidence: 1 }), finding('decision')]))
    expect(j.predicted).toBe('decision')
    expect(j.extra).toBe(1)
    expect(j.decidedOk).toBe(true)
    expect(j.authorityOk).toBe(false)
  })

  it('does not score authority the labels leave out, and sets errors aside', () => {
    expect(judge(kase('d2', 'decision'), run('d2', [finding('decision')])).authorityOk).toBeUndefined()
    const s = summarize([kase('d3', 'decision')], [judge(kase('d3', 'decision'), run('d3', [], { error: 'throttled' }))])
    expect(s.scored).toBe(0)
    expect(s.errors).toEqual(['d3: throttled'])
  })

  it('reports suggestions taken for decisions and lists each false alarm and miss', () => {
    const cases = [kase('s1', 'suggestion'), kase('s2', 'suggestion'), kase('n1', 'none'), kase('d1', 'decision')]
    const runs = [run('s1', [finding('decision')]), run('s2', [finding('suggestion')]), run('n1', []), run('d1', [])]
    const s = summarize(cases, cases.map((c, i) => judge(c, runs[i]!)))
    expect(s.suggestionTakenForDecision).toBe('50% (1/2)')
    expect(s.falseAlarmRate).toBe('33% (1/3)')
    expect(s.missRate).toBe('100% (1/1)')
    expect(s.falseAlarms).toHaveLength(1)
    expect(s.falseAlarms[0]).toContain('s1')
    expect(s.misses[0]).toContain('d1')
  })
})
