import type { H3Event } from 'h3'
import { isUuid } from '#shared/utils/ids'
import { sectionize } from '../services/documents/sectionize'

/*
 * Shared steps for the library's server routes: finding a document the caller may see, parsing a
 * draft into sections, and the workspace's calendar day.
 */

export interface DraftSection { number: string; heading: string; depth: number; body: string }

export const MAX_DOCUMENT_CHARS = 500_000

/** Today in a time zone, as YYYY-MM-DD. */
export const todayInZone = (zone: string | null | undefined) => new Date().toLocaleDateString('en-CA', { timeZone: zone || 'UTC' })

/** A file name made safe for a download's name: letters, digits, spaces and a few marks */
export const fileName = (s: string) => s.replace(/[^\w .()-]+/g, '').replace(/\s+/g, ' ').trim()

/** "Dec 26, 2026, 3:04 PM EST". dateStyle/timeStyle can't be combined with timeZoneName, so the parts are spelled out. */
export const timeInZone = (iso: string, zone: string | null | undefined) =>
  new Date(iso).toLocaleString('en-US', { timeZone: zone || 'UTC', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

/** A draft's sections, as act_on_revision stores them on publish. Throws 400 when there is nothing to publish. */
export function draftSections(markdown: string): DraftSection[] {
  if (!markdown.trim()) throw createError({ statusCode: 400, statusMessage: 'The document is empty' })
  if (markdown.length > MAX_DOCUMENT_CHARS) throw createError({ statusCode: 413, statusMessage: 'The document is too long (500 KB of text at most)' })
  const sections = sectionize(markdown).map((s) => ({ number: s.number.slice(0, 20), heading: s.heading.slice(0, 300), depth: Math.min(Math.max(s.depth, 0), 6), body: s.body }))
  if (!sections.length) throw createError({ statusCode: 400, statusMessage: 'The document has no text' })
  return sections
}

export type DocumentRecord = {
  id: string; org_id: string; number: string; title: string; status: 'draft' | 'published' | 'archived'; doc_type: string
  sync_mode: string; platform: string; owner_user_id: string | null; current_version: number; review_interval_months: number
  next_review_on: string | null; requires_acknowledgment: boolean; retain_until: string | null; archived_at: string | null
  department_id: string; department: { id: string; name: string; code: string } | null
  organization: { time_zone: string; handles_phi: boolean; document_retention_years: number; default_review_months: number; name: string } | null
}

/**
 * The caller's membership plus the document, read through the caller's own session so row level
 * security decides whether it exists for them (viewers don't see drafts or the archive).
 */
export async function documentFor(event: H3Event, need: 'member' | 'editor' | 'admin' = 'member') {
  const id = getRouterParam(event, 'id')
  const orgId = getMethod(event) === 'GET' ? getQuery(event).orgId : (await readBody<{ orgId?: unknown }>(event).catch(() => ({} as { orgId?: unknown })))?.orgId
  const who = await member(event, orgId, need)
  if (!isUuid(id)) throw createError({ statusCode: 400, statusMessage: 'Missing document' })
  const { data } = await who.db.from('document')
    .select('id, org_id, number, title, status, doc_type, sync_mode, platform, owner_user_id, current_version, review_interval_months, next_review_on, requires_acknowledgment, retain_until, archived_at, department_id, department(id, name, code), organization(name, time_zone, handles_phi, document_retention_years, default_review_months)')
    .eq('id', id).maybeSingle()
  if (!data || data.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That document no longer exists' })
  return { who, doc: data as unknown as DocumentRecord, orgId: orgId as string }
}

/** Owners of a document and admins may review, archive and restore it. */
export function mayManage(who: { userId: string; role: string }, doc: { owner_user_id: string | null }) {
  return who.role === 'owner' || who.role === 'admin' || doc.owner_user_id === who.userId
}

/** The open whole-document draft of a document, if there is one. */
export async function openDraft(documentId: string) {
  const { data } = await admin().from('revision')
    .select('id, ref, status, title, rationale, change_type, effective_on, after, before, base_version, proposed_by, sections')
    .eq('document_id', documentId).eq('kind', 'document').in('status', ['draft', 'pending', 'changes_requested'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  return data
}

/** A member's printed name as of now, for signatures. */
export const signerName = (who: { name: string }) => who.name.trim() || 'Member'
