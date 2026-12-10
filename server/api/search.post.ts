import { z } from 'zod'
import { searchSections, syncIndex } from '../services/retrieval'

/*
 * Searches the caller's SOP sections: by meaning and exact words (hybrid, the default), or by
 * words only (fast, no AI call). Runs as the caller, so row level security decides what is found.
 */
const Body = z.object({
  orgId: z.string().uuid(),
  query: z.string().trim().min(1).max(500),
  limit: z.number().int().min(1).max(30).default(10),
  mode: z.enum(['hybrid', 'words']).default('hybrid'),
})

export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId)

  let semantic = false
  let hits: Awaited<ReturnType<typeof searchSections>>['hits']
  if (b.mode === 'hybrid') {
    await syncIndex(b.orgId, { budgetMs: 6_000, maxSections: 240 }).catch((e) => console.warn('[search] index sync failed', e?.message))
    ;({ hits, semantic } = await searchSections(who.db as any, b.orgId, b.query, b.limit))
  } else {
    const { data, error } = await who.db.rpc('search_sections', { p_org: b.orgId, p_query: b.query, p_embedding: null as any, p_limit: b.limit })
    if (error) throw createError({ statusCode: 500, statusMessage: 'Search failed' })
    hits = (data ?? []).map((r) => ({
      sectionId: r.section_id, documentId: r.document_id, documentNumber: r.document_number, documentTitle: r.document_title, documentStatus: r.document_status,
      number: r.number, heading: r.heading, body: r.body, passage: r.passage, semanticRank: r.semantic_rank, lexicalRank: r.lexical_rank, score: r.score,
    }))
  }
  return {
    semantic,
    hits: hits.map((h) => ({
      sectionId: h.sectionId, documentId: h.documentId, documentNumber: h.documentNumber, documentTitle: h.documentTitle, documentStatus: h.documentStatus,
      number: h.number, heading: h.heading, excerpt: h.body.slice(0, 300), semanticRank: h.semanticRank, lexicalRank: h.lexicalRank, score: h.score,
    })),
  }
})
