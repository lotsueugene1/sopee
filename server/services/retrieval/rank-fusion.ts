/**
 * Reciprocal Rank Fusion (Cormack, Clarke & Büttcher, 2009).
 *
 * Combines ranked lists from retrievers that score on incompatible scales
 * (cosine distance from pgvector, ts_rank from full-text search) using only
 * each item's position: score(d) = Σ 1 / (k + rank_i(d)), rank starting at 1.
 * k = 60 is the value from the paper and needs no tuning.
 */

export interface Ranked {
  id: string
}

export interface Fused {
  id: string
  score: number
  /** 1-based rank in each input list, or null where the item was absent */
  ranks: (number | null)[]
}

export function reciprocalRankFusion(lists: Ranked[][], options: { k?: number; limit?: number } = {}): Fused[] {
  const k = options.k ?? 60
  if (k <= 0) throw new RangeError('k must be positive')

  const fused = new Map<string, Fused>()

  lists.forEach((list, listIndex) => {
    const seen = new Set<string>()
    list.forEach((item, position) => {
      if (seen.has(item.id)) return // a retriever repeating an id must not count twice
      seen.add(item.id)

      let entry = fused.get(item.id)
      if (!entry) {
        entry = { id: item.id, score: 0, ranks: lists.map(() => null) }
        fused.set(item.id, entry)
      }
      const rank = position + 1
      entry.ranks[listIndex] = rank
      entry.score += 1 / (k + rank)
    })
  })

  const sorted = [...fused.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return options.limit === undefined ? sorted : sorted.slice(0, options.limit)
}
