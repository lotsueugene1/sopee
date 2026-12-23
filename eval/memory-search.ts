/*
 * Stand-in for server/services/retrieval (only for the eval's second stage). Impact analysis calls
 * searchSections() and syncIndex(); in the app those run the search_sections SQL function against
 * Postgres. Here the same seven demo SOPs (app/fixtures) are searched in memory with the same
 * embedding model (Cohere Embed v4 on Bedrock, via the app's own embed.ts) and the same Reciprocal
 * Rank Fusion (k = 60, the app's rank-fusion.ts). The word-matching half is simpler than Postgres
 * full-text search, so treat section results as indicative of the real path, not identical to it.
 */
import { fixturesAt } from '~~/app/fixtures/index.ts'
import { embedPassages, embedQuery } from '~~/server/services/retrieval/embed.ts'
import { reciprocalRankFusion } from '~~/server/services/retrieval/rank-fusion.ts'

const NUMBERS: Record<string, string> = {
  d_refund: 'SUP-001', d_expense: 'FIN-001', d_incident: 'ENG-001', d_onboarding: 'PPL-001',
  d_vendor: 'LEG-001', d_shipping: 'OPS-001', d_remote: 'PPL-002',
}

interface Doc { sectionId: string; documentId: string; documentNumber: string; documentTitle: string; number: string; heading: string; body: string; text: string }

const STOP = new Set('the and for are but not you all any can had her was one our out has have from this that with they will what when your into than then them were been also just only over such more most some very about after before would could should their there these those which while where whom'.split(' '))
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9$]+/g) ?? []).filter((w) => w.length >= 3 && !STOP.has(w)))

const docs: Doc[] = fixturesAt(Date.now()).documents.flatMap((d) => d.sections.map((s) => ({
  sectionId: s.id, documentId: d.id, documentNumber: NUMBERS[d.id] ?? d.id, documentTitle: d.title,
  number: s.number, heading: s.heading, body: s.body, text: `${s.heading}\n${s.body}`,
})))

let vectors: Promise<number[][]> | null = null
const cosine = (a: number[], b: number[]) => {
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]! }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1)
}

/** Every section id the searches returned for the current case (the eval resets it per case) */
export const surfaced = new Set<string>()

export async function syncIndex() {
  return { indexed: 0, remaining: false }
}

export async function searchSections(_db: unknown, _orgId: string, query: string, limit: number, signal?: AbortSignal) {
  vectors ??= embedPassages(docs.map((d) => d.text), signal)
  const [all, q] = await Promise.all([vectors, embedQuery(query, signal)])
  const semantic = docs.map((d, i) => ({ id: d.sectionId, s: cosine(all[i]!, q) })).sort((a, b) => b.s - a.s)
  const terms = words(query)
  const lexical = docs.map((d) => {
    const have = words(d.text)
    let n = 0
    for (const t of terms) if (have.has(t)) n++
    return { id: d.sectionId, s: n }
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
  const fused = reciprocalRankFusion([semantic, lexical], { k: 60, limit })
  const byId = new Map(docs.map((d) => [d.sectionId, d]))
  const hits = fused.map((f) => {
    const d = byId.get(f.id)!
    surfaced.add(d.sectionId)
    return {
      sectionId: d.sectionId, documentId: d.documentId, documentNumber: d.documentNumber, documentTitle: d.documentTitle, documentStatus: 'published',
      number: d.number, heading: d.heading, body: d.body, passage: null, semanticRank: f.ranks[0], lexicalRank: f.ranks[1], score: f.score,
    }
  })
  return { hits, semantic: true }
}

export const sectionIds = new Set(docs.map((d) => d.sectionId))
