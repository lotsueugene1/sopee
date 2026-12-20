import type { SopDocument, Tone } from '#shared/types/sopee'
import { TEMPLATE_HINT, reviewState } from '#shared/library'

/*
 * One status for a document in lists and headers, most urgent first: archived, a draft that was
 * never published, not in force yet, review overdue, review due, published.
 */
export type Standing = 'archived' | 'draft' | 'in_review' | 'changes_requested' | 'scheduled' | 'review_overdue' | 'review_due' | 'published'

export function standing(d: SopDocument, today: string): Standing {
  if (d.status === 'archived') return 'archived'
  if (d.status === 'draft') return d.openDraft?.status === 'pending' ? 'in_review' : d.openDraft?.status === 'changes_requested' ? 'changes_requested' : 'draft'
  if (d.versions?.length && d.versions.every((v) => v.effectiveOn > today)) return 'scheduled'
  const r = reviewState(d.nextReviewOn, today)
  return r === 'overdue' ? 'review_overdue' : r === 'due_soon' ? 'review_due' : 'published'
}

export const STANDING: Record<Standing, { label: string; tone: Tone }> = {
  archived: { label: 'Archived', tone: 'idle' },
  draft: { label: 'Draft', tone: 'idle' },
  in_review: { label: 'In review', tone: 'warn' },
  changes_requested: { label: 'Changes requested', tone: 'bad' },
  scheduled: { label: 'Not in force yet', tone: 'info' },
  review_overdue: { label: 'Review overdue', tone: 'bad' },
  review_due: { label: 'Review due', tone: 'warn' },
  published: { label: 'Published', tone: 'ok' },
}

/** Whether `userId` still has to acknowledge the current version. */
export const needsAcknowledgment = (d: SopDocument, userId: string | undefined) =>
  !!userId && d.status === 'published' && d.requiresAcknowledgment && d.version > 0
  && !d.acknowledgments.some((a) => a.version === d.version && a.userId === userId)

/**
 * The headings of a Markdown document (levels 1 to 3, outside code blocks) with the text under
 * each. The editor's quick outline; the server's sectionizer is the authority when it publishes.
 */
export function outline(markdown: string): { heading: string; level: number; body: string }[] {
  const out: { heading: string; level: number; body: string }[] = []
  let fence: string | null = null
  let lead = ''
  for (const line of markdown.split('\n')) {
    const f = /^\s{0,3}(```|~~~)/.exec(line)
    if (f) fence = fence ? (fence === f[1] ? null : fence) : f[1]!
    const h = fence ? null : /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) out.push({ heading: h[2]!.replace(/[*_`]/g, ''), level: h[1]!.length, body: '' })
    else if (out.length) out[out.length - 1]!.body += `${line}\n`
    else lead += `${line}\n`
  }
  if (lead.trim()) out.unshift({ heading: 'Introduction', level: 0, body: lead })
  return out
}

/** Headings whose text still has template guidance ("Replace this: …") in it. */
export const unfilledHeadings = (markdown: string) => outline(markdown).filter((s) => s.body.includes(TEMPLATE_HINT)).map((s) => s.heading)

/** The document's owner and workspace admins manage it: properties, reviews, archiving. */
export const canManageDocument = (d: { owner?: { id: string } | null }, me: { id: string; access: string } | null | undefined) =>
  !!me && (me.access === 'owner' || me.access === 'admin' || d.owner?.id === me.id)
