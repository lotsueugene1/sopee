import { DOC_TYPES, SIGNATURE_MEANING, type DocType } from '#shared/library'

/*
 * Everything printed around a document's text on an export: what it is, which version, whether
 * that version is in force, who signed it and what each signature means (21 CFR 11.50), and its
 * revision history. Exports say "Uncontrolled when printed": the controlled copy is in Sopee.
 */

export interface Signature { name: string; meaning: string; at: string; step: string }
export interface HistoryRow { label: string; effectiveOn: string; summary: string; signatures: string }
export interface ControlledCopy {
  org: string
  number: string
  title: string
  type: string
  department: string
  owner: string
  versionLabel: string
  effectiveOn: string
  standing: string
  signatures: Signature[]
  nextReview: string | null
  history: HistoryRow[]
  printedAt: string
  printedBy: string
  url: string
  markdown: string
}

export const UNCONTROLLED = 'Uncontrolled when printed. The controlled copy is in Sopee.'

type Db = ReturnType<typeof admin>

export async function controlledCopy(db: Db, input: {
  documentId: string; version: number | null; printedBy: string; origin: string
}): Promise<ControlledCopy> {
  const { data: doc } = await db.from('document')
    .select('id, org_id, number, title, doc_type, status, owner_user_id, current_version, next_review_on, archived_at, department(name), organization(name, time_zone)')
    .eq('id', input.documentId).single()
  if (!doc) throw createError({ statusCode: 404, statusMessage: 'That document no longer exists' })
  const zone = (doc as any).organization?.time_zone ?? 'UTC'
  const [{ data: versions }, { data: owner }] = await Promise.all([
    db.from('document_version').select('version, label, effective_on, summary, markdown, revision_id').eq('document_id', doc.id).order('version', { ascending: false }),
    doc.owner_user_id ? db.from('org_member').select('display_name').eq('org_id', doc.org_id).eq('user_id', doc.owner_user_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  const all = versions ?? []
  const v = all.find((x) => x.version === (input.version ?? doc.current_version))
  if (!v) throw createError({ statusCode: 404, statusMessage: input.version ? 'That version doesn’t exist' : 'This document has no published version yet' })

  const revisionIds = all.map((x) => x.revision_id).filter((x): x is string => !!x)
  const { data: approvals } = revisionIds.length
    ? await db.from('approval').select('revision_id, stage, stage_label, signed_name, meaning, acted_at, action').in('revision_id', revisionIds).eq('action', 'approved').order('stage')
    : { data: [] as any[] }
  // dateStyle/timeStyle can't be combined with timeZoneName, so the parts are spelled out
  const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: zone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'medium' })
  const signaturesOf = (revisionId: string | null): Signature[] => (approvals ?? []).filter((a) => a.revision_id === revisionId && a.acted_at).map((a) => ({
    name: a.signed_name ?? 'Former member', meaning: SIGNATURE_MEANING[(a.meaning ?? 'approval') as 'review' | 'approval'], at: when(a.acted_at!), step: a.stage_label ?? '',
  }))

  const today = new Date().toLocaleDateString('en-CA', { timeZone: zone })
  const inForce = all.find((x) => x.effective_on <= today)
  const standing = doc.status === 'archived' ? 'Archived: not for use'
    : v.effective_on > today ? `Not in force yet: takes effect ${day(v.effective_on)}`
    : v === inForce ? 'In force' : 'Superseded: not for use'

  return {
    org: (doc as any).organization?.name ?? '',
    number: doc.number,
    title: doc.title,
    type: DOC_TYPES[doc.doc_type as DocType]?.label ?? 'Document',
    department: (doc as any).department?.name ?? '',
    owner: owner?.display_name || 'Unassigned',
    versionLabel: v.label,
    effectiveOn: day(v.effective_on),
    standing,
    signatures: signaturesOf(v.revision_id),
    nextReview: doc.status === 'published' && doc.next_review_on ? day(doc.next_review_on) : null,
    history: all.map((x) => ({
      label: x.label, effectiveOn: day(x.effective_on), summary: x.summary || (x.revision_id ? '' : 'Imported'),
      signatures: signaturesOf(x.revision_id).map((s) => `${s.meaning} by ${s.name}, ${s.at}`).join('; ') || (x.revision_id ? '' : 'Imported before Sopee recorded approvals'),
    })),
    printedAt: when(new Date().toISOString()),
    printedBy: input.printedBy,
    url: `${input.origin}/library/${doc.id}`,
    markdown: v.markdown,
  }
}

/** The facts printed in the box at the top of every export. */
export function controlRows(c: ControlledCopy): [string, string][] {
  return [
    ['Document', `${c.number} · ${c.type}`],
    ['Department', c.department],
    ['Owner', c.owner],
    ['Version', `${c.versionLabel} · effective ${c.effectiveOn}`],
    ['Status', c.standing],
    ['Signed', c.signatures.length ? c.signatures.map((s) => `${s.meaning} by ${s.name}${s.step ? ` (${s.step})` : ''}, ${s.at}`).join('\n') : 'No approval recorded in Sopee for this version'],
    ...(c.nextReview ? [['Next review', c.nextReview] as [string, string]] : []),
    ['Printed', `${c.printedAt} by ${c.printedBy}`],
  ]
}
