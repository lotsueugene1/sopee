import { chunkText, passageContent } from './chunk'
import { EMBEDDING_MODEL, embedPassages, embedQuery } from './embed'

/*
 * Keeping the index current, and searching it.
 *
 * A publish queues an index job for each section it changed (embed_section, run by the job
 * runner, which the app asks to run straight after the publish), and every search first catches up
 * on anything still out of date. Stale passages are never used: a section whose text changed since
 * it was indexed is re-embedded before its passages count, and until then the full-text half of the
 * search still finds it by its current words.
 */

type Db = ReturnType<typeof admin>

export interface SyncResult {
  indexed: number
  /** Sections still waiting (the time or size budget ran out) */
  remaining: boolean
  failed: number
}

/** Re-indexes a workspace's stale sections, within a time budget. Runs as service_role. */
export async function syncIndex(orgId: string, opts: { budgetMs: number; maxSections?: number; signal?: AbortSignal }): Promise<SyncResult> {
  const db: Db = admin()
  const started = Date.now()
  const result: SyncResult = { indexed: 0, remaining: false, failed: 0 }
  const per = Math.min(opts.maxSections ?? 120, 120)

  while (Date.now() - started < opts.budgetMs) {
    const { data: stale, error } = await db.rpc('stale_sections', { p_org: orgId, p_limit: per })
    if (error) throw new Error(`stale_sections: ${error.message}`)
    if (!stale?.length) return { ...result, remaining: false }

    const plans = stale.map((s) => {
      const passages = chunkText(s.body)
      return { s, contents: passages.map((p) => passageContent({ number: s.document_number, title: s.document_title }, s, p)) }
    })
    const texts = plans.flatMap((p) => p.contents)
    const vectors = texts.length ? await embedPassages(texts, opts.signal) : []

    let at = 0
    const writes = plans.map((p) => {
      const chunks = p.contents.map((content, ordinal) => ({ ordinal, content, embedding: vectors[at++]! }))
      return db.rpc('replace_section_chunks', { p_section: p.s.section_id, p_md5: p.s.source_md5, p_model: EMBEDDING_MODEL(), p_chunks: chunks as any })
    })
    let changedMeanwhile = 0
    for (const r of await Promise.all(writes)) {
      if (r.error) {
        result.failed++
        console.warn('[index] replace failed', r.error.code, r.error.message)
      } else if (r.data) result.indexed++
      else changedMeanwhile++
    }
    // A section that changed mid-embed stays stale and is picked up by the next sync; stop rather
    // than spin on it (or on a failing write) within this one
    if (result.failed || changedMeanwhile || stale.length < per || (opts.maxSections && result.indexed >= opts.maxSections)) {
      result.remaining = stale.length >= per || changedMeanwhile > 0 || result.failed > 0
      return result
    }
  }
  return { ...result, remaining: true }
}

export interface SectionHit {
  sectionId: string
  documentId: string
  documentNumber: string
  documentTitle: string
  documentStatus: string
  number: string | null
  heading: string | null
  body: string
  /** The closest passage, for long sections found by meaning */
  passage: string | null
  semanticRank: number | null
  lexicalRank: number | null
  score: number
}

/**
 * Hybrid search as the caller (their session, so row level security applies). Without an
 * embedding (the embedding service failed) it falls back to words only and says so.
 */
export async function searchSections(db: Db, orgId: string, query: string, limit: number, signal?: AbortSignal): Promise<{ hits: SectionHit[]; semantic: boolean }> {
  let embedding: number[] | null = null
  try {
    embedding = await embedQuery(query, signal)
  } catch (e: any) {
    if (signal?.aborted) throw e
    console.warn('[search] query embedding failed; searching by words only', e?.name, e?.message)
  }
  const { data, error } = await db.rpc('search_sections', { p_org: orgId, p_query: query, p_embedding: embedding ? JSON.stringify(embedding) : (null as any), p_limit: limit })
  if (error) throw new Error(`search_sections: ${error.message}`)
  return {
    semantic: !!embedding,
    hits: (data ?? []).map((r) => ({
      sectionId: r.section_id, documentId: r.document_id, documentNumber: r.document_number, documentTitle: r.document_title, documentStatus: r.document_status,
      number: r.number, heading: r.heading, body: r.body, passage: r.passage, semanticRank: r.semantic_rank, lexicalRank: r.lexical_rank, score: r.score,
    })),
  }
}
