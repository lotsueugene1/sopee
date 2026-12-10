import { describe, expect, it } from 'vitest'
import { reciprocalRankFusion } from '~~/server/services/retrieval/rank-fusion'

const ids = (...xs: string[]) => xs.map((id) => ({ id }))

describe('reciprocalRankFusion', () => {
  it('ranks an item found by both retrievers above items found by one', () => {
    const semantic = ids('refund-window', 'returns', 'shipping')
    const keyword = ids('pricing', 'refund-window', 'warranty')
    const fused = reciprocalRankFusion([semantic, keyword])
    expect(fused[0]!.id).toBe('refund-window')
    expect(fused[0]!.ranks).toEqual([1, 2])
  })

  it('uses k = 60 by default: score is the sum of 1/(60 + rank)', () => {
    const [top] = reciprocalRankFusion([ids('a'), ids('a')])
    expect(top!.score).toBeCloseTo(2 / 61, 12)
  })

  it('records null rank where an item is absent from a list', () => {
    const fused = reciprocalRankFusion([ids('a'), ids('b')])
    expect(fused.find((f) => f.id === 'b')!.ranks).toEqual([null, 1])
  })

  it('does not double count an id repeated within one list', () => {
    const [a] = reciprocalRankFusion([ids('a', 'a', 'a')])
    expect(a!.score).toBeCloseTo(1 / 61, 12)
  })

  it('breaks score ties deterministically by id', () => {
    const fused = reciprocalRankFusion([ids('b'), ids('a')])
    expect(fused.map((f) => f.id)).toEqual(['a', 'b'])
  })

  it('respects limit and handles empty input', () => {
    expect(reciprocalRankFusion([ids('a', 'b', 'c')], { limit: 2 })).toHaveLength(2)
    expect(reciprocalRankFusion([])).toEqual([])
    expect(reciprocalRankFusion([[], []])).toEqual([])
  })

  it('rejects a non-positive k', () => {
    expect(() => reciprocalRankFusion([ids('a')], { k: 0 })).toThrow(RangeError)
  })
})
