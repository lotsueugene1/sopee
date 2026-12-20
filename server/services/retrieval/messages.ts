import { EMBEDDING_MODEL, embedPassages, embedQuery } from './embed'

/*
 * Kept Slack messages and meeting lines, found by their words and their meaning. Each message is
 * embedded on its own, from its own text, so nothing of a deleted or expired message outlives it in
 * another's entry; the index catches up when someone asks, as the SOP index does.
 */

type Db = ReturnType<typeof admin>

/** Indexes a workspace's new and edited kept messages, within a time budget. Runs as service_role. */
export async function syncMessageIndex(orgId: string, opts: { budgetMs: number; maxMessages?: number; signal?: AbortSignal }) {
  const db: Db = admin()
  const started = Date.now()
  const per = Math.min(opts.maxMessages ?? 200, 200)
  let indexed = 0
  while (Date.now() - started < opts.budgetMs) {
    const { data: stale, error } = await db.rpc('stale_messages', { p_org: orgId, p_limit: per })
    if (error) throw new Error(`stale_messages: ${error.message}`)
    if (!stale?.length) return { indexed, remaining: false }
    const vectors = await embedPassages(stale.map((m) => `${m.author_name} in ${m.channel || m.source}: ${m.body}`), opts.signal)
    const rows = stale.map((m, i) => ({ message_id: m.message_id, md5: m.source_md5, embedding: vectors[i] }))
    const { data: saved, error: putError } = await db.rpc('put_message_embeddings', { p_model: EMBEDDING_MODEL(), p_rows: rows as any })
    if (putError) throw new Error(`put_message_embeddings: ${putError.message}`)
    indexed += saved ?? 0
    // Edited meanwhile, or the batch was the last: the next search picks up the rest
    if ((saved ?? 0) < stale.length || stale.length < per || (opts.maxMessages && indexed >= opts.maxMessages)) return { indexed, remaining: stale.length >= per }
  }
  return { indexed, remaining: true }
}

export interface MessageHit {
  messageId: string
  conversationId: string
  meetingId: string | null
  source: string
  channel: string
  title: string
  externalUrl: string | null
  authorName: string
  sentAt: string
  body: string
  score: number
}

/** Hybrid search as the caller, words only when the question can't be embedded */
export async function searchMessages(db: Db, orgId: string, query: string, limit: number, opts: { words?: boolean; signal?: AbortSignal } = {}): Promise<{ hits: MessageHit[]; semantic: boolean }> {
  let embedding: number[] | null = null
  if (!opts.words) {
    try {
      embedding = await embedQuery(query, opts.signal)
    } catch (e: any) {
      if (opts.signal?.aborted) throw e
      console.warn('[search] query embedding failed; searching messages by words only', e?.name, e?.message)
    }
  }
  const { data, error } = await db.rpc('search_messages', { p_org: orgId, p_query: query, p_embedding: embedding ? JSON.stringify(embedding) : (null as any), p_limit: limit })
  if (error) throw new Error(`search_messages: ${error.message}`)
  return {
    semantic: !!embedding,
    hits: (data ?? []).map((r) => ({
      messageId: r.message_id, conversationId: r.conversation_id, meetingId: r.meeting_id, source: r.source, channel: r.channel, title: r.title, externalUrl: r.external_url,
      authorName: r.author_name, sentAt: r.sent_at, body: r.body, score: r.score,
    })),
  }
}
