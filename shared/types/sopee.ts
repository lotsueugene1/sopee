export type DecisionStatus = 'detected' | 'matched' | 'drafted' | 'pending' | 'approved' | 'rejected' | 'dismissed'
export type RevisionStatus = 'draft' | 'drafted' | 'pending' | 'changes_requested' | 'approved' | 'published' | 'rejected' | 'stale'
export type ApprovalAction = 'pending' | 'approved' | 'changes_requested' | 'rejected' | 'skipped'
export type SourceKind = 'slack' | 'teams' | 'meeting' | 'zoom' | 'google_meet' | 'transcript'
export type DocPlatform = 'sopee' | 'google_docs' | 'notion' | 'confluence' | 'sharepoint' | 'word'
export type MemberRole = 'owner' | 'admin' | 'approver' | 'viewer'

export interface Person {
  id: string
  name: string
  role?: string
  initials: string
}

export interface Message {
  id: string
  author: Person
  text: string
  at: string // ISO
}

export interface Conversation {
  id: string
  source: SourceKind
  channel: string
  title?: string
  messages: Message[]
  occurredAt: string
  externalUrl?: string | null
  /** The meeting it was said in */
  meetingId?: string | null
  /** Set when the transcript was deleted (retention, an admin, or a stopped recording); decisions stay */
  contentDeleted?: { at: string; note: string } | null
}

export interface Meeting {
  id: string
  title: string
  /** The call's link; null for a transcript someone added */
  url: string | null
  /** Uploaded or pasted by someone, not recorded by the notetaker */
  added: boolean
  /** Added as a recording, which Amazon Transcribe turned into text */
  recording: boolean
  platform: 'zoom' | 'google_meet' | 'teams' | 'other'
  status: 'requested' | 'joining' | 'waiting_room' | 'recording' | 'processing' | 'done' | 'failed' | 'left' | 'cancelled'
  statusDetail: string | null
  requestedBy: Person | null
  requestedAt: string
  /** When the requester confirmed everyone in the meeting knew it would be recorded */
  consentConfirmedAt: string | null
  startedAt: string | null
  endedAt: string | null
  conversationId: string | null
  /** The provider's copy of the recording has been deleted */
  mediaDeletedAt: string | null
  transcriptDeletedAt: string | null
}

export interface Decision {
  id: string
  ref: string
  summary: string
  quote: string
  rationale: string
  confidence: number // 0..1
  status: DecisionStatus
  source: SourceKind
  channel: string
  conversationId: string
  evidenceMessageIds: string[]
  impactedTeams: string[]
  detectedAt: string
  /** What was said: settled, put forward, or only an idea */
  kind: import('#shared/decisions').DecisionKind
  changeType: Revision['changeType']
  /** YYYY-MM-DD, when the conversation said when it takes effect */
  effectiveOn: string | null
  /** Limits on where, to whom or for how long it applies */
  scopeNote: string
  /** Whoever settled it (for a proposal: put it forward) */
  decidedBy: { userId: string | null; name: string; title: string } | null
  decidedMessageId: string | null
  /** Whether the decision authority rules allowed that person to make it */
  authority: import('#shared/decisions').AuthorityStatus
  authorityReason: string
  confirmedBy: Person | null
  confirmedAt: string | null
  /** A later decision that overturned this one */
  supersededBy: string | null
  detectedBy: 'sopee' | 'person'
  /** The messages that show it, each with what it did */
  evidence: { messageId: string; role: import('#shared/decisions').EvidenceRole }[]
  impact: import('#shared/decisions').DecisionImpact | null
}

/** A change request across several documents: its changes publish together once all are approved */
export interface ChangeSet {
  id: string
  /** CR-… */
  ref: string
  title: string
  rationale: string
  decisionId: string | null
  effectiveOn: string | null
  /** open: in review. stale: a document changed underneath it. rejected: one of its changes was rejected */
  status: 'open' | 'published' | 'rejected' | 'stale'
  createdBy: Person | null
  createdAt: string
  closedAt: string | null
  revisionIds: string[]
}

export interface SopSection {
  id: string
  documentId: string
  ordinal: number
  number: string
  heading: string
  body: string
  depth?: number
  lastRevisionId?: string | null
  updatedAt?: string
}

export interface Department {
  id: string
  name: string
  /** Prefix of its documents' numbers (OPS → OPS-001) */
  code: string
  documentCount: number
}

export interface DocReview {
  id: string
  version: number
  outcome: 'current' | 'needs_revision'
  note: string | null
  signedName: string
  reviewer: Person | null
  at: string
  nextReviewOn: string | null
}

export interface DocAcknowledgment {
  version: number
  userId: string | null
  signedName: string
  at: string
}

export interface SopDocument {
  id: string
  /** Permanent identifier from its department (OPS-001) */
  number: string
  title: string
  docType: import('#shared/library').DocType
  /** draft: never published; published: in force or scheduled; archived: retired, kept for retention */
  status: import('#shared/library').DocStatus
  department: { id: string; name: string; code: string } | null
  reviewIntervalMonths: number
  /** YYYY-MM-DD; null while it has never been published */
  nextReviewOn: string | null
  requiresAcknowledgment: boolean
  archived: { at: string; by: Person | null; reason: string; retainUntil: string } | null
  reviews: DocReview[]
  acknowledgments: DocAcknowledgment[]
  /** The open whole-document draft, if someone is writing a new version */
  openDraft: Revision | null
  owner: Person
  platform: DocPlatform
  /** Internal sequence: orders history and spots stale drafts. People see `versionLabel`. */
  version: number
  /** The current version's label: its publish date (2026-12-09, then .2 for a later publish that day) */
  versionLabel?: string
  /** The day the current version took or takes effect, YYYY-MM-DD */
  effectiveOn?: string
  sections: SopSection[]
  updatedAt: string
  pendingRevisions: number
  tags: string[]
  /** The department's name: approval rules match it as the team affected */
  team?: string
  syncMode?: 'hosted' | 'linked'
  syncStatus?: 'ok' | 'pending_publish' | 'drift' | 'error' | 'reconnect'
  externalUrl?: string | null
  versions?: DocVersion[]
}

export interface DocVersion {
  version: number
  /** Publish date in the workspace's time zone, set by the database */
  label: string
  /** YYYY-MM-DD: the revision's effective date, else the publish date */
  effectiveOn: string
  changeType?: Revision['changeType']
  summary: string
  revisionId: string | null
  createdAt: string
  createdBy: Person | null
}

export interface Approver {
  person: Person
  action: ApprovalAction
  actedAt?: string
  note?: string
  stage?: number
  stageLabel?: string
  mode?: 'all' | 'any'
  actedBy?: Person | null
  /** Printed name at the time of signing, and what the signature means */
  signedName?: string | null
  meaning?: 'review' | 'approval' | null
}

export interface Revision {
  id: string
  ref: string
  title: string
  /** The decision Sopee drafted this from; null when a person proposed it directly */
  decisionId: string | null
  documentId: string
  /** section: a change to one section. document: a whole new version (before/after are the full text) */
  kind: 'section' | 'document'
  /** Null for whole-document changes, and for changes to a section a later version removed */
  sectionId: string | null
  baseVersion: number
  before: string
  after: string
  summary: string
  status: RevisionStatus
  approvers: Approver[]
  createdAt: string
  publishedAt?: string | null
  publishedVersion?: number | null
  workflowId?: string | null
  /** Who proposed it; null when Sopee drafted it from a decision */
  proposedBy?: Person | null
  changeType?: 'policy' | 'procedure' | 'contact' | 'wording' | null
  /** YYYY-MM-DD when the change takes effect on a day other than the day it is published */
  effectiveOn?: string | null
  /** Whether the approval rules let the proposer approve it, as they were when it was sent */
  selfApproval?: boolean
  /** The change request across documents it belongs to, if any */
  changeSetId?: string | null
}

export interface AuditEvent {
  id: string
  at: string
  actor: Person | 'sopee'
  action: string
  /** Machine code, e.g. revision.published */
  code?: string
  subject: string
  detail?: string
}

export type Tone = 'neutral' | 'accent' | 'ok' | 'info' | 'warn' | 'bad' | 'idle'

export interface Member extends Person {
  email: string
  access: MemberRole
  team: string
  joinedAt: string
}

export interface Invitation {
  id: string
  email: string
  access: Exclude<MemberRole, 'owner'>
  status: 'pending' | 'accepted' | 'revoked'
  token: string
  createdAt: string
  expiresAt: string
  invitedBy: Person | null
}
