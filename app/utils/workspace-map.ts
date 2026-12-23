import type { Database } from '#shared/types/db'
import type {
  Approver, AuditEvent, ChangeSet, Conversation, Decision, DecisionStatus, Department, DocVersion, Invitation, Meeting, Member, MemberRole, Person, Revision, SopDocument,
} from '#shared/types/sopee'
import { isUnpublishedChange, type DocStatus, type DocType } from '#shared/library'
import { retentionLabel } from '#shared/meetings'
import { fileSize } from './format'
import { reminderEvery } from '#shared/notifications'
import { ACCESS_LABEL } from '#shared/utils/roles'
import { impactFrom, type AuthorityStatus, type DecisionKind, type EvidenceRole } from '#shared/decisions'

/*
 * Database rows → the shapes pages render. Pure functions (no Vue, no I/O) so the mapping is
 * testable and the pages never see column names.
 */

type T = Database['public']['Tables']
export type Row<K extends keyof T> = T[K]['Row']

export type DocumentRow = Row<'document'> & {
  document_section: Pick<Row<'document_section'>, 'id' | 'ordinal' | 'number' | 'heading' | 'depth' | 'body' | 'last_revision_id' | 'updated_at'>[]
  document_version: Pick<Row<'document_version'>, 'version' | 'label' | 'effective_on' | 'summary' | 'revision_id' | 'created_at' | 'created_by'>[]
  document_review?: Row<'document_review'>[]
  document_acknowledgment?: Pick<Row<'document_acknowledgment'>, 'version' | 'user_id' | 'signed_name' | 'acknowledged_at'>[]
}
export type ConversationRow = Row<'conversation'> & { message: Row<'message'>[] }
export type DecisionRow = Row<'decision'> & { decision_evidence: { message_id: string; role?: string }[] }
export type RevisionRow = Omit<Row<'revision'>, 'sections'> & { approval: Row<'approval'>[] }

export interface RawWorkspace {
  org: Row<'organization'>
  members: Row<'org_member'>[]
  documents: DocumentRow[]
  conversations: ConversationRow[]
  decisions: DecisionRow[]
  revisions: RevisionRow[]
  workflows: Row<'approval_workflow'>[]
  audit: Row<'audit_event'>[]
  integrations: Row<'integration'>[]
  channels: Row<'monitored_channel'>[]
  invitations: Row<'invitation'>[]
  meetings: Row<'meeting'>[]
  departments?: Row<'department'>[]
  changeSets?: Row<'change_set'>[]
  authority?: Row<'decision_authority'> | null
  /** People who have left: the name the workspace knew them by */
  formerMembers?: Pick<Row<'former_member'>, 'user_id' | 'name'>[]
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? parts[0]![0]! + parts.at(-1)![0]! : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
}

export function toMember(m: Row<'org_member'>): Member {
  const name = m.display_name || m.email.split('@')[0] || 'Member'
  return { id: m.user_id, name, role: m.title, initials: initials(name), email: m.email, access: m.role as MemberRole, team: m.team, joinedAt: m.joined_at }
}

const UNKNOWN: Person = { id: 'unknown', name: 'Former member', role: '', initials: '?' }
/** An approver nobody knows the name of any more: a signature keeps their name */
const formerApprover = (approvalId: string, signedName: string | null): Person => {
  const name = signedName || 'Former member'
  return { id: `former:${approvalId}`, name, role: '', initials: signedName ? initials(signedName) : '?' }
}

export function buildWorkspace(raw: RawWorkspace) {
  const members = raw.members.map(toMember).sort((a, b) => ACCESS_ORDER[a.access] - ACCESS_ORDER[b.access] || a.name.localeCompare(b.name))
  const memberById = new Map(members.map((m) => [m.id, m]))
  const formerById = new Map((raw.formerMembers ?? []).filter((f) => !memberById.has(f.user_id)).map((f): [string, Person] => [f.user_id, { id: f.user_id, name: f.name, role: 'Former member', initials: initials(f.name) }]))
  const known = (id: string | null | undefined): Person | undefined => (id ? memberById.get(id) ?? formerById.get(id) : undefined)
  const person = (id: string | null | undefined): Person | null => (id ? known(id) ?? UNKNOWN : null)

  const meetingOf = new Map((raw.meetings ?? []).filter((m) => m.conversation_id).map((m) => [m.conversation_id!, m.id]))
  const conversations: Conversation[] = raw.conversations.map((c) => ({
    id: c.id,
    source: c.source as Conversation['source'],
    channel: c.channel,
    title: c.title || undefined,
    occurredAt: c.started_at,
    externalUrl: c.external_url,
    meetingId: meetingOf.get(c.id) ?? null,
    messages: [...c.message]
      .sort((a, b) => a.sent_at.localeCompare(b.sent_at))
      .map((m) => ({ id: m.id, at: m.sent_at, text: m.body, author: { id: `ext:${m.author_external_id ?? m.author_name}`, name: m.author_name, role: m.author_title, initials: initials(m.author_name) } })),
    contentDeleted: c.content_deleted_at ? { at: c.content_deleted_at, note: c.content_deleted_note ?? 'Transcript deleted' } : null,
  }))
  const conversationById = new Map(conversations.map((c) => [c.id, c]))

  const decisions: Decision[] = raw.decisions.map((d) => {
    const conv = conversationById.get(d.conversation_id)
    const evidence = d.decision_evidence.map((e) => e.message_id)
    const said = (id: string | null | undefined) => (id ? conv?.messages.find((m) => m.id === id)?.text : undefined)
    const quote = said(d.decided_message_id) ?? conv?.messages.filter((m) => evidence.includes(m.id)).at(-1)?.text ?? d.summary
    return {
      id: d.id, ref: d.ref, summary: d.summary, quote, rationale: d.detail, confidence: Number(d.confidence),
      status: (d.status === 'drafted' ? 'pending' : d.status) as DecisionStatus,
      source: (conv?.source ?? 'slack') as Decision['source'], channel: conv?.channel ?? '', conversationId: d.conversation_id,
      evidenceMessageIds: evidence, impactedTeams: d.impacted_teams, detectedAt: d.detected_at,
      kind: (d.kind ?? 'decision') as DecisionKind, changeType: (d.change_type ?? null) as Decision['changeType'],
      effectiveOn: d.effective_on ?? null, scopeNote: d.scope_note ?? '',
      decidedBy: d.decided_by_name ? { userId: d.decided_by_user_id, name: d.decided_by_name, title: d.decided_by_title ?? '' } : null,
      decidedMessageId: d.decided_message_id ?? null,
      authority: (d.authority ?? 'unchecked') as AuthorityStatus, authorityReason: d.authority_reason ?? '',
      confirmedBy: person(d.confirmed_by), confirmedAt: d.confirmed_at ?? null, supersededBy: d.superseded_by ?? null,
      detectedBy: (d.detected_by ?? 'sopee') as Decision['detectedBy'],
      evidence: d.decision_evidence.map((e) => ({ messageId: e.message_id, role: (e.role ?? 'context') as EvidenceRole })),
      impact: impactFrom(d.impact),
    }
  })

  const revisions: Revision[] = raw.revisions.map((r) => ({
    id: r.id, ref: r.ref, title: r.title, decisionId: r.decision_id, documentId: r.document_id, kind: (r.kind ?? 'section') as Revision['kind'], sectionId: r.section_id,
    baseVersion: r.base_version, before: r.before, after: r.after, summary: r.rationale, status: r.status as Revision['status'],
    createdAt: r.created_at, publishedAt: r.published_at, publishedVersion: r.published_version, workflowId: r.workflow_id,
    proposedBy: person(r.proposed_by),
    changeType: (r.change_type ?? null) as Revision['changeType'],
    effectiveOn: r.effective_on ?? null,
    selfApproval: !!r.self_approval,
    changeSetId: r.change_set_id ?? null,
    approvers: [...r.approval]
      .map((a) => ({ a, who: known(a.approver_user_id) ?? formerApprover(a.id, a.signed_name) }))
      .sort((x, y) => x.a.stage - y.a.stage || x.who.name.localeCompare(y.who.name))
      .map(({ a, who }): Approver => ({
        person: who, action: a.action as Approver['action'], actedAt: a.acted_at ?? undefined, note: a.note ?? undefined,
        stage: a.stage, stageLabel: a.stage_label, mode: a.mode as 'all' | 'any', actedBy: person(a.acted_by),
        signedName: a.signed_name, meaning: (a.meaning ?? null) as Approver['meaning'],
      })),
  }))

  const changeTypeOf = new Map(revisions.map((r) => [r.id, r.changeType]))
  const departmentById = new Map((raw.departments ?? []).map((x) => [x.id, x]))
  const documents: SopDocument[] = raw.documents.map((d) => {
    const versions = [...d.document_version].sort((a, b) => b.version - a.version).map((v): DocVersion => ({
      version: v.version, label: v.label, effectiveOn: v.effective_on, changeType: v.revision_id ? changeTypeOf.get(v.revision_id) ?? null : null,
      summary: v.summary, revisionId: v.revision_id, createdAt: v.created_at, createdBy: person(v.created_by),
    }))
    const dept = departmentById.get(d.department_id) ?? null
    return {
    id: d.id, number: d.number, title: d.title, docType: d.doc_type as DocType, status: d.status as DocStatus,
    department: dept ? { id: dept.id, name: dept.name, code: dept.code } : null,
    team: dept?.name, tags: dept ? [dept.name] : [], platform: d.platform as SopDocument['platform'],
    syncMode: d.sync_mode as SopDocument['syncMode'], syncStatus: d.sync_status as SopDocument['syncStatus'], externalUrl: d.external_url,
    owner: person(d.owner_user_id) ?? { id: 'unassigned', name: 'Unassigned', role: '', initials: '–' },
    version: d.current_version, versionLabel: versions[0]?.label, effectiveOn: versions[0]?.effectiveOn, updatedAt: d.updated_at,
    reviewIntervalMonths: d.review_interval_months, nextReviewOn: d.next_review_on, requiresAcknowledgment: d.requires_acknowledgment,
    archived: d.archived_at ? { at: d.archived_at, by: person(d.archived_by), reason: d.archive_reason ?? '', retainUntil: d.retain_until ?? '' } : null,
    reviews: [...(d.document_review ?? [])].sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at)).map((r) => ({
      id: r.id, version: r.version, outcome: r.outcome as 'current' | 'needs_revision', note: r.note, signedName: r.signed_name,
      reviewer: person(r.reviewed_by), at: r.reviewed_at, nextReviewOn: r.next_review_on,
    })),
    acknowledgments: (d.document_acknowledgment ?? []).map((a) => ({ version: a.version, userId: a.user_id, signedName: a.signed_name, at: a.acknowledged_at })),
    openDraft: revisions.find((r) => r.documentId === d.id && r.kind === 'document' && (r.status === 'draft' || r.status === 'pending' || r.status === 'changes_requested')) ?? null,
    pendingRevisions: revisions.filter((r) => r.documentId === d.id && isUnpublishedChange(r.status)).length,
    sections: [...d.document_section].sort((a, b) => a.ordinal - b.ordinal).map((s) => ({
      id: s.id, documentId: d.id, ordinal: s.ordinal, number: s.number, heading: s.heading, body: s.body, depth: s.depth, lastRevisionId: s.last_revision_id, updatedAt: s.updated_at,
    })),
    versions,
    }
  }).sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }))

  const departments: Department[] = (raw.departments ?? []).map((x) => ({
    id: x.id, name: x.name, code: x.code, documentCount: raw.documents.filter((d) => d.department_id === x.id).length,
  })).sort((a, b) => a.name.localeCompare(b.name))

  // Audit rows are never edited, so publishes keep the internal version number; show its label instead
  const labels = new Map(documents.flatMap((d) => (d.versions ?? []).map((v) => [`${d.id}:${v.version}`, v.label] as const)))
  const labelOf = (documentId: string, version: number) => labels.get(`${documentId}:${version}`)
  const auditEvents: AuditEvent[] = raw.audit.map((e) => ({
    id: String(e.id), at: e.at, actor: known(e.actor_user_id) ?? (e.actor_label && e.actor_label !== 'Sopee' ? { id: 'label', name: e.actor_label, initials: initials(e.actor_label) } : e.actor_user_id ? UNKNOWN : 'sopee'),
    action: auditAction(e), code: e.action, subject: selfAction(e) ? '' : e.target_label || e.target_id, detail: auditDetail(e, labelOf),
  }))

  const invitations: Invitation[] = raw.invitations
    .filter((i) => i.status === 'pending')
    .map((i) => ({ id: i.id, email: i.email, access: i.role as Invitation['access'], status: i.status as Invitation['status'], token: i.token, createdAt: i.created_at, expiresAt: i.expires_at, invitedBy: person(i.invited_by) }))

  const meetings: Meeting[] = (raw.meetings ?? []).map((m) => ({
    id: m.id, title: m.title, url: m.url, added: m.provider === 'upload', recording: m.provider === 'upload' && !!m.external_id, platform: m.platform as Meeting['platform'], status: m.status as Meeting['status'],
    statusDetail: m.status_detail, requestedBy: person(m.requested_by), requestedAt: m.created_at,
    consentConfirmedAt: m.consent_attested_at, startedAt: m.started_at, endedAt: m.ended_at, conversationId: m.conversation_id,
    mediaDeletedAt: m.media_deleted_at, transcriptDeletedAt: m.transcript_deleted_at,
  }))

  const changeSets: ChangeSet[] = (raw.changeSets ?? []).map((c) => ({
    id: c.id, ref: c.ref, title: c.title, rationale: c.rationale, decisionId: c.decision_id, effectiveOn: c.effective_on,
    status: c.status as ChangeSet['status'], createdBy: person(c.created_by), createdAt: c.created_at, closedAt: c.closed_at,
    revisionIds: revisions.filter((r) => r.changeSetId === c.id).map((r) => r.id),
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return { members, conversations, decisions, revisions, documents, auditEvents, invitations, meetings, departments, changeSets }
}

type ByRole<T> = Record<MemberRole, T>
export const ACCESS_ORDER: ByRole<number> = { owner: 0, admin: 1, approver: 2, viewer: 3 }
export { ACCESS_LABEL }

/** What a department rename changed, for its toast: "Renamed to Care. The team is renamed in 3 members and 1 approval rule too" */
export function departmentRenamedMessage(d: { new: string; members: number; decisions: number; authority_rules: number; approval_rules: number }): string {
  const n = (count: number, one: string, many: string) => (count ? `${count} ${count === 1 ? one : many}` : null)
  const also = [n(d.members, 'member', 'members'), n(d.decisions, 'decision', 'decisions'), n(d.authority_rules, 'authority rule', 'authority rules'), n(d.approval_rules, 'approval rule', 'approval rules')]
    .filter((x): x is string => !!x)
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(also)
  return `Renamed to ${d.new}${list ? `. The team is renamed in ${list} too` : ''}`
}

/** Someone joining is both who acted and who it's about, so the line names them once ("James Chen joined the workspace") */
const selfAction = (e: { action: string; actor_user_id: string | null; target_id: string }) => e.action === 'member.joined' && e.actor_user_id === e.target_id

const AUDIT_LABEL: Record<string, string> = {
  'organization.created': 'created the workspace',
  'member.joined': 'joined the workspace',
  'member.invited': 'invited',
  'member.removed': 'removed',
  'member.left': 'left the workspace',
  'organization.updated': 'updated the settings of',
  'member.role_changed': 'changed the role of',
  'member.updated': 'changed the title or team of',
  'member.renamed': 'changed their name to',
  'decision.detected': 'detected decision',
  'decision.confirmed': 'confirmed decision',
  'decision.dismissed': 'dismissed decision',
  'decision.restored': 'restored decision',
  'decision.superseded': 'marked as overturned',
  'decision_authority.updated': 'updated the',
  'change_set.proposed': 'proposed change request',
  'change_set.published': 'published change request',
  'revision.drafted': 'drafted revision',
  'revision.approved': 'approved',
  'revision.override': 'used Admin override to approve',
  'channel.enabled': 'started reading',
  'channel.disabled': 'stopped reading',
  'revision.request_changes': 'requested changes',
  'revision.reject': 'rejected',
  'revision.published': 'published',
  'revision.stale': 'flagged as outdated',
  'revision.approvers_changed': 'changed the approvers of',
  'revision.edited': 'edited the draft of',
  'revision.proposed': 'proposed a change to',
  'workflow.saved': 'updated the',
  'workflow.removed': 'removed the custom workflow for',
  'integration.connected': 'connected',
  'integration.disconnected': 'disconnected',
  'messages.deleted': 'deleted the messages kept from',
  'document.imported': 'added SOP',
  'document.created': 'created document',
  'document.draft_started': 'started a new version of',
  'document.discarded': 'discarded the draft document',
  'revision.discarded': 'discarded the draft',
  'document.updated': 'changed the properties of',
  'document.reviewed': 'reviewed',
  'document.acknowledged': 'acknowledged',
  'document.archived': 'archived',
  'document.restored': 'restored',
  'document.deleted': 'deleted',
  'document.exported': 'exported',
  'library.report_exported': 'exported the',
  'department.created': 'created department',
  'department.renamed': 'renamed department',
  'department.deleted': 'deleted department',
  'meeting.requested': 'sent the notetaker to',
  'meeting.left': 'removed the notetaker from',
  'meeting.stopped': 'stopped the recording of',
  'meeting.transcribed': 'saved the transcript of',
  'meeting.transcript_added': 'added the transcript of',
  'meeting.recording_added': 'added the recording of',
  'meeting.recording_failed': 'couldn’t transcribe the recording of',
  'reminders.sent': 'sent reminders in',
  'training.created': 'created the training',
  'training.updated': 'changed the training',
  'training.published': 'published the training',
  'training.assigned': 'assigned the training',
  'training.unassigned': 'unassigned the training',
  'training.archived': 'archived the training',
  'training.restored': 'restored the training',
  'training.deleted': 'deleted the training',
  'training.quiz_published': 'published a quiz in',
  'training.quiz_unpublished': 'unpublished a quiz in',
  'training.quiz_deleted': 'deleted a quiz in',
  'training.quiz_drafted': 'had Sopee Agent draft quiz questions in',
  'training.quiz_attempted': 'took a quiz in',
  'training.quiz_attempts_given': 'gave more quiz attempts in',
  'training.reminded': 'sent a reminder about',
  'training.report_exported': 'exported the',
  'meeting.transcript_deleted': 'deleted the transcript of',
  'meeting.speaker_named': 'named a speaker in',
  'meeting.deleted': 'deleted the meeting',
  'transcript.expired': 'deleted expired transcript lines from',
}

/** Each kind of event by name, for filtering the audit log: "Change approved", "Notetaker sent" */
const AUDIT_EVENT_NAME: Record<string, string> = {
  'organization.created': 'Workspace created',
  'organization.updated': 'Workspace settings changed',
  'member.joined': 'Member joined',
  'member.invited': 'Member invited',
  'member.removed': 'Member removed',
  'member.left': 'Member left',
  'member.role_changed': 'Access changed',
  'member.updated': 'Title or team changed',
  'member.renamed': 'Name changed',
  'decision.detected': 'Decision detected',
  'decision.confirmed': 'Decision confirmed',
  'decision.dismissed': 'Decision dismissed',
  'decision.restored': 'Decision restored',
  'decision.superseded': 'Decision overturned',
  'decision_authority.updated': 'Decision authority changed',
  'change_set.proposed': 'Change request proposed',
  'change_set.published': 'Change request published',
  'revision.drafted': 'Change drafted',
  'revision.edited': 'Draft edited',
  'revision.discarded': 'Draft discarded',
  'revision.proposed': 'Change proposed',
  'revision.approved': 'Change approved',
  'revision.override': 'Admin override',
  'channel.enabled': 'Channel turned on',
  'channel.disabled': 'Channel turned off',
  'revision.request_changes': 'Changes requested',
  'revision.reject': 'Change rejected',
  'revision.published': 'Change published',
  'revision.stale': 'Change flagged as outdated',
  'revision.approvers_changed': 'Approvers changed',
  'workflow.saved': 'Approval rules changed',
  'workflow.removed': 'Custom workflow removed',
  'integration.connected': 'Integration connected',
  'integration.disconnected': 'Integration disconnected',
  'messages.deleted': 'Kept messages deleted',
  'document.imported': 'Document imported',
  'document.created': 'Document created',
  'document.draft_started': 'New version started',
  'document.discarded': 'Draft document discarded',
  'document.updated': 'Document properties changed',
  'document.reviewed': 'Document reviewed',
  'document.acknowledged': 'Reading confirmed',
  'document.archived': 'Document archived',
  'document.restored': 'Document restored',
  'document.deleted': 'Document deleted',
  'document.exported': 'Document exported',
  'library.report_exported': 'Library report exported',
  'department.created': 'Department created',
  'department.renamed': 'Department renamed',
  'department.deleted': 'Department deleted',
  'meeting.requested': 'Notetaker sent',
  'meeting.left': 'Notetaker removed',
  'meeting.stopped': 'Recording stopped',
  'meeting.transcribed': 'Transcript saved',
  'meeting.transcript_added': 'Transcript added',
  'meeting.recording_added': 'Recording added',
  'meeting.recording_failed': 'Recording not transcribed',
  'reminders.sent': 'Reminders sent',
  'training.created': 'Training created',
  'training.updated': 'Training changed',
  'training.published': 'Training published',
  'training.assigned': 'Training assigned',
  'training.unassigned': 'Training unassigned',
  'training.archived': 'Training archived',
  'training.restored': 'Training restored',
  'training.deleted': 'Training deleted',
  'training.quiz_published': 'Quiz published',
  'training.quiz_unpublished': 'Quiz unpublished',
  'training.quiz_deleted': 'Quiz deleted',
  'training.quiz_drafted': 'Quiz questions drafted',
  'training.quiz_attempted': 'Quiz taken',
  'training.quiz_attempts_given': 'Quiz attempts given',
  'training.reminded': 'Training reminder sent',
  'training.report_exported': 'Training report exported',
  'meeting.transcript_deleted': 'Transcript deleted',
  'meeting.speaker_named': 'Speaker named',
  'meeting.deleted': 'Meeting deleted',
  'transcript.expired': 'Expired transcript lines deleted',
}
export function auditEventName(code: string): string {
  const name = AUDIT_EVENT_NAME[code] ?? code.replace(/[._]/g, ' ')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function auditAction(e: Row<'audit_event'>): string {
  // Saves from before approval rules were one policy are labelled "all SOPs"; the record stays as written
  if (e.action === 'workflow.saved' && e.target_label === 'all SOPs') return 'updated the approval rules for'
  return AUDIT_LABEL[e.action] ?? e.action.replace(/[._]/g, ' ')
}

function auditDetail(e: Row<'audit_event'>, labelOf: (documentId: string, version: number) => string | undefined): string | undefined {
  const d = (e.detail ?? {}) as Record<string, unknown>
  if (e.action === 'document.reviewed') return `${d.outcome === 'current' ? 'Still current' : 'Needs revising'}${typeof d.note === 'string' && d.note ? `: ${d.note}` : ''}${d.outcome === 'current' && typeof d.next_review_on === 'string' ? ` · next review ${d.next_review_on}` : ''}`
  if (e.action === 'messages.deleted' && typeof d.messages === 'number') return `${d.messages} ${d.messages === 1 ? 'message' : 'messages'}, ${d.reason === 'removed' ? 'after Sopee was removed from it' : 'after it was disconnected'}`
  if (e.action === 'document.archived') return `${typeof d.reason === 'string' ? d.reason : 'Archived'}${typeof d.retain_until === 'string' ? ` · kept until ${d.retain_until}` : ''}`
  if (e.action === 'document.exported') return `${String(d.format ?? '').toUpperCase()}${typeof d.version === 'string' ? ` · version ${d.version}` : ''}`
  if (e.action === 'library.report_exported') return typeof d.documents === 'number' ? `${d.documents} documents` : undefined
  if (e.action === 'document.created') return [typeof d.department === 'string' ? d.department : null, d.origin === 'import' ? 'imported' : null].filter(Boolean).join(' · ') || undefined
  if (e.action === 'document.updated') {
    const parts = Object.entries(d).map(([k, v]) => Array.isArray(v) ? `${k.replace('_', ' ')}: ${v[0]} → ${v[1]}` : `${k.replace('_', ' ')}: ${String(v)}`)
    return parts.join(' · ') || undefined
  }
  if (e.action === 'change_set.proposed' && Array.isArray(d.documents)) return `${d.documents.join(', ')}${typeof d.takes_effect === 'string' ? ` · takes effect ${d.takes_effect}` : ''}`
  if (e.action === 'change_set.published' && typeof d.documents === 'number') return `${d.documents} ${d.documents === 1 ? 'document' : 'documents'} published together`
  if (e.action === 'decision_authority.updated' && typeof d.rules === 'number') return `${d.rules} ${d.rules === 1 ? 'rule' : 'rules'}${typeof d.changed === 'number' && d.changed ? ` · ${d.changed} open ${d.changed === 1 ? 'decision' : 'decisions'} re-checked with a new result` : ''}`
  if (e.action === 'decision.superseded' && typeof d.by === 'string') return `Overturned by ${d.by}`
  if (e.action === 'revision.override' && typeof d.reason === 'string') return `${d.all_steps ? 'Every remaining step' : 'The current step'}, on behalf of its approvers. Reason: ${d.reason}`
  // Someone could no longer approve: "Aisha Bello is now a viewer. “SOP owner” goes to the owners and admins"
  if (e.action === 'revision.approvers_changed' && typeof d.reason === 'string') {
    const step = typeof d.step === 'string' && d.step ? `“${d.step}”` : 'The step'
    return `${d.reason}. ${step} ${d.to_admins ? 'goes to the owners and admins' : 'goes on without them'}`
  }
  if (e.action === 'member.updated') {
    const field = (k: 'title' | 'team', label: string) => Array.isArray(d[k]) ? `${label}: ${d[k][0] || 'none'} → ${d[k][1] || 'none'}` : null
    const changed = typeof d.decisions_changed === 'number' && d.decisions_changed ? `${d.decisions_changed} open ${d.decisions_changed === 1 ? 'decision' : 'decisions'} re-checked with a new result` : null
    return [field('title', 'Title'), field('team', 'Team'), changed].filter(Boolean).join(' · ') || undefined
  }
  if (e.action === 'member.renamed' && Array.isArray(d.name) && d.name[0]) return `Previously ${d.name[0]}`
  if (typeof d.note === 'string' && d.note) return d.note
  if (typeof d.version === 'number') {
    const label = labelOf(e.target_id, d.version)
    return `${label ? `Version ${label}` : 'New version'}${typeof d.revision === 'string' ? ` · ${d.revision}` : ''}`
  }
  if ('effective_on' in d) return typeof d.effective_on === 'string' ? `Takes effect ${d.effective_on}` : 'Takes effect when published'
  if (typeof d.channel === 'string') return `${d.channel}${typeof d.confidence === 'number' ? `, confidence ${Math.round(d.confidence * 100)}%` : ''}`
  if (e.action === 'meeting.requested') return typeof d.failed === 'string' ? d.failed : d.consent_confirmed ? 'Confirmed everyone knew it would be recorded' : undefined
  if (e.action === 'meeting.stopped') return typeof d.by === 'string' ? `${d.by} typed “stop recording” in the chat. Nothing was kept` : 'Someone typed “stop recording” in the chat. Nothing was kept'
  if (e.action === 'meeting.left' && d.discarded) return 'The recording was discarded'
  if ((e.action === 'meeting.transcribed' || e.action === 'transcript.expired') && typeof d.lines === 'number') return `${d.lines} ${d.lines === 1 ? 'line' : 'lines'}`
  if (e.action === 'meeting.recording_added' && typeof d.format === 'string') return `${d.format.toUpperCase()}${typeof d.bytes === 'number' ? `, ${fileSize(d.bytes)}` : ''}. Confirmed everyone knew it was being recorded`
  if (e.action === 'meeting.recording_failed' && typeof d.reason === 'string') return d.reason
  if (e.action === 'meeting.speaker_named' && typeof d.speaker === 'string') {
    const checked = Array.isArray(d.rechecked) ? (d.rechecked as { ref: string }[]).map((r) => r.ref) : []
    return `${d.speaker} is ${d.as}${checked.length ? `. Checked again: ${checked.join(', ')}` : ''}`
  }
  if (e.action === 'meeting.transcript_added' && typeof d.lines === 'number') return `${d.lines} ${d.lines === 1 ? 'turn' : 'turns'} from ${d.speakers} ${d.speakers === 1 ? 'speaker' : 'speakers'}. Confirmed everyone knew it was being recorded`
  if ('handles_phi' in d) return d.handles_phi ? 'Handles protected health information' : 'Doesn’t handle protected health information'
  if (e.action === 'training.assigned' && Array.isArray(d.to)) return `${(d.to as string[]).join(', ')}${d.required === false ? ' · Optional' : ''}`
  if (e.action === 'training.unassigned' && typeof d.from === 'string') return d.from
  if (e.action === 'training.updated' && Array.isArray(d.changed)) return `Changed its ${(d.changed as string[]).join(', ')}`
  if (e.action === 'training.quiz_attempted' && typeof d.document === 'string') return `${d.document} · ${d.score}% · ${d.passed ? 'passed' : 'not passed'}`
  if (e.action === 'training.quiz_attempts_given' && typeof d.document === 'string') return `${d.document} · ${typeof d.person === 'string' ? `${d.person} · ` : ''}${d.attempts} more`
  if (e.action === 'training.reminded' && typeof d.people === 'number') return `${d.people} ${d.people === 1 ? 'person' : 'people'}${d.message ? ' · with a message' : ''}`
  if (e.action === 'training.report_exported') return typeof d.rows === 'number' ? `${d.rows} ${d.rows === 1 ? 'row' : 'rows'}` : undefined
  if (e.action === 'training.quiz_published' && typeof d.document === 'string') return `${d.document} · ${d.questions} ${d.questions === 1 ? 'question' : 'questions'} · pass mark ${d.passMark}%`
  if (e.action === 'reminders.sent' && typeof d.reminded === 'number') return d.reminded ? `${d.reminded} ${d.reminded === 1 ? 'thing' : 'things'} still waiting on people` : 'Nothing was due a reminder yet'
  if (typeof d.reminder_days === 'number') return `Reminders: ${reminderEvery(d.reminder_days)}`
  if ('meeting_retention_days' in d) return `Meeting transcripts kept: ${retentionLabel(d.meeting_retention_days as number | null).toLowerCase()}`
  if (typeof d.role === 'string') return ACCESS_LABEL[d.role as MemberRole] ?? d.role
  if (typeof d.text === 'string') return d.text
  return undefined
}

/** Monday-start week labels, oldest first. */
export function weekStarts(count: number, now = Date.now()): Date[] {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return Array.from({ length: count }, (_, i) => new Date(d.getTime() - (count - 1 - i) * 7 * 86_400_000))
}

export const weekLabel = (d: Date) => d.toLocaleDateString('en', { month: 'short', day: 'numeric' })

const SOURCE_GROUP: Record<string, 'slack' | 'meeting'> = { slack: 'slack', meeting: 'meeting', zoom: 'meeting', google_meet: 'meeting', transcript: 'meeting' }

/** Decisions per week by source, and median hours from drafting to publishing, for the last `count` weeks. */
export function analyticsSeries(decisions: Decision[], revisions: Revision[], count = 16, now = Date.now()) {
  const starts = weekStarts(count, now)
  const index = (iso: string) => {
    const t = new Date(iso).getTime()
    for (let i = starts.length - 1; i >= 0; i--) if (t >= starts[i]!.getTime()) return t < starts[i]!.getTime() + 7 * 86_400_000 ? i : -1
    return -1
  }
  const series = { slack: Array(count).fill(0) as number[], meeting: Array(count).fill(0) as number[] }
  for (const d of decisions) {
    const i = index(d.detectedAt)
    if (i >= 0) series[SOURCE_GROUP[d.source] ?? 'slack'][i]!++
  }
  const hours: number[][] = Array.from({ length: count }, () => [])
  for (const r of revisions) {
    if (r.status !== 'published' || !r.publishedAt) continue
    const i = index(r.publishedAt)
    if (i >= 0) hours[i]!.push((new Date(r.publishedAt).getTime() - new Date(r.createdAt).getTime()) / 3_600_000)
  }
  const median = (xs: number[]) => {
    if (!xs.length) return null
    const s = [...xs].sort((a, b) => a - b)
    const m = Math.floor(s.length / 2)
    return Math.round(s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2)
  }
  return {
    weeks: starts.map((d) => d.toLocaleDateString('en', { month: 'short', day: 'numeric' })),
    ...series,
    timeToApproval: hours.map(median),
  }
}
