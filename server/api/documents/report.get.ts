import { DOC_TYPES, SIGNATURE_MEANING, reviewState, type DocType } from '#shared/library'

const REVIEW_LABEL = { ok: 'On schedule', due_soon: 'Due within 30 days', overdue: 'Overdue', none: '' } as const
const STATUS_LABEL: Record<string, string> = { draft: 'Draft', published: 'Published', archived: 'Archived' }

/**
 * The document control report: one row per document with what an auditor asks for (number,
 * owner, the version in force, who signed it, review dates, acknowledgments, retention). Editors
 * see every document; viewers only those in force, as in the library.
 */
export default defineEventHandler(async (event) => {
  const who = await member(event, getQuery(event).orgId, 'member')
  const orgId = String(getQuery(event).orgId)
  const db = who.db
  const [{ data: org }, { data: docs }, { data: members }] = await Promise.all([
    db.from('organization').select('name, time_zone').eq('id', orgId).single(),
    db.from('document').select('id, number, title, doc_type, status, platform, owner_user_id, current_version, review_interval_months, next_review_on, requires_acknowledgment, archived_at, archive_reason, retain_until, department(name), document_version(version, label, effective_on, revision_id), document_review(reviewed_at, outcome, signed_name), document_acknowledgment(version, user_id)').eq('org_id', orgId).order('number'),
    db.from('org_member').select('user_id, display_name').eq('org_id', orgId),
  ])
  const zone = org?.time_zone ?? 'UTC'
  const today = new Date().toLocaleDateString('en-CA', { timeZone: zone })
  const name = new Map((members ?? []).map((m) => [m.user_id, m.display_name]))
  const revisionIds = (docs ?? []).flatMap((d) => d.document_version.map((v) => v.revision_id)).filter((x): x is string => !!x)
  const { data: approvals } = revisionIds.length
    ? await db.from('approval').select('revision_id, signed_name, meaning, acted_at').in('revision_id', revisionIds).eq('action', 'approved')
    : { data: [] as { revision_id: string; signed_name: string | null; meaning: string | null; acted_at: string | null }[] }
  const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: zone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

  const header = ['Number', 'Title', 'Type', 'Department', 'Status', 'Source', 'Owner', 'Current version', 'Effective', 'Signed', 'Review every (months)', 'Last reviewed', 'Next review', 'Review status', 'Acknowledgment required', 'Acknowledged (current version)', 'Archived', 'Archive reason', 'Keep until']
  const rows = (docs ?? []).map((d) => {
    const versions = [...d.document_version].sort((a, b) => b.version - a.version)
    const current = versions.find((v) => v.version === d.current_version)
    const signed = (approvals ?? []).filter((a) => current && a.revision_id === current.revision_id && a.acted_at)
      .map((a) => `${SIGNATURE_MEANING[(a.meaning ?? 'approval') as 'review' | 'approval']} by ${a.signed_name ?? 'Former member'}, ${when(a.acted_at!)}`).join('; ')
    const lastReview = [...d.document_review].sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at))[0]
    const acks = new Set(d.document_acknowledgment.filter((a) => a.version === d.current_version).map((a) => a.user_id)).size
    return [
      d.number, d.title, DOC_TYPES[d.doc_type as DocType]?.label ?? d.doc_type, (d as any).department?.name ?? '', STATUS_LABEL[d.status] ?? d.status,
      d.platform === 'sopee' ? 'Sopee' : d.platform, name.get(d.owner_user_id ?? '') ?? '', current?.label ?? '', current?.effective_on ?? '',
      signed || (current && !current.revision_id ? 'Imported before Sopee recorded approvals' : ''),
      d.review_interval_months, lastReview ? `${when(lastReview.reviewed_at)} by ${lastReview.signed_name} (${lastReview.outcome === 'current' ? 'still current' : 'needs revising'})` : '',
      d.status === 'published' ? d.next_review_on ?? '' : '', d.status === 'published' ? REVIEW_LABEL[reviewState(d.next_review_on, today)] : '',
      d.requires_acknowledgment ? 'Yes' : 'No', d.requires_acknowledgment && d.status === 'published' ? `${acks} of ${(members ?? []).length}` : '',
      d.archived_at ? when(d.archived_at) : '', d.archive_reason ?? '', d.retain_until ?? '',
    ]
  })
  await auditAs(who, orgId, 'library.report_exported', { type: 'library', id: orgId, label: 'document control report' }, { documents: rows.length })
  const csv = '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="Document control report ${today}.csv"`,
    'cache-control': 'private, no-store',
  })
  return csv
})
