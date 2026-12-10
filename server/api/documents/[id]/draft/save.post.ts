import { z } from 'zod'
import { isCalendarDay } from '#shared/utils/calendar-day'

const Body = z.object({
  orgId: z.string().uuid(),
  markdown: z.string().max(MAX_DOCUMENT_CHARS, 'The document is too long (500 KB of text at most)'),
  title: z.string().trim().max(140, 'Keep the summary under 140 characters').default(''),
  rationale: z.string().trim().max(2000).default(''),
  changeType: z.enum(['policy', 'procedure', 'contact', 'wording']).nullish(),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date for when it takes effect')
    .refine((v) => isCalendarDay(v) && v >= '2000-01-01' && v <= '2099-12-31', 'Pick a real date for when it takes effect').nullish(),
})

/**
 * Saves the open whole-document draft (the editor autosaves through this). Its sections are
 * parsed here, so what publishes is exactly what the editor showed. Editing text that approvers
 * already signed sends it back to them (see resubmit_after_edit).
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const { who, doc, orgId } = await documentFor(event, 'editor')
  if (doc.status === 'archived') throw createError({ statusCode: 409, statusMessage: 'This document is archived. Restore it before changing it.' })
  const rev = await openDraft(doc.id)
  if (!rev) throw createError({ statusCode: 404, statusMessage: 'This draft was published, sent back or discarded. Reload to see the latest.' })

  const sections = draftSections(b.markdown)
  const changed = rev.after !== b.markdown || rev.title !== b.title || rev.rationale !== b.rationale
    || (rev.change_type ?? null) !== (b.changeType ?? null) || (rev.effective_on ?? null) !== (b.effectiveOn ?? null)
  if (!changed) return { ref: rev.ref, status: rev.status, sections: sections.length }

  const { data, error } = await admin().from('revision').update({
    after: b.markdown, sections: sections as any, title: b.title, rationale: b.rationale, change_type: b.changeType ?? null, effective_on: b.effectiveOn ?? null,
  }).eq('id', rev.id).select('status').single()
  if (error || !data) {
    console.warn('[documents] draft save failed', error?.code, error?.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not save the draft' })
  }
  // A draft nobody has seen yet is the author's notebook; once it's with approvers, every edit is on the record
  if (rev.status !== 'draft') await auditAs(who, orgId, 'revision.edited', { type: 'revision', id: rev.ref, label: b.title || rev.title }, { document: `${doc.number} ${doc.title}`, approvals_reset: true })
  return { ref: rev.ref, status: data.status, sections: sections.length }
})
