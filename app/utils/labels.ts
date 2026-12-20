import type { Meeting, SourceKind } from '#shared/types/sopee'
import { CHANGE_TYPES, type ChangeType } from '#shared/workflow'
import { PROGRESS_LABEL } from '#shared/training'
import { DOC_TYPES, type DocType } from '#shared/library'

/*
 * What things are called on screen, in one place, so a pill and the filter for it always say the
 * same thing.
 */

/** The kinds of document as drop-down choices, each with what it's for */
export const DOC_TYPE_OPTIONS = (Object.keys(DOC_TYPES) as DocType[]).map((k) => ({ value: k, label: DOC_TYPES[k].label, hint: DOC_TYPES[k].hint }))
/** The kinds of change as drop-down choices, each with what it covers */
export const CHANGE_TYPE_OPTIONS = (Object.keys(CHANGE_TYPES) as ChangeType[]).map((k) => ({ value: k, label: CHANGE_TYPES[k].label, hint: CHANGE_TYPES[k].hint }))

/** Decision, change, training and quiz statuses (UiStatusPill) */
export const STATUS_LABEL: Record<string, string> = {
  detected: 'Detected',
  matched: 'Matched',
  drafted: 'Drafted',
  pending: 'Pending review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Rejected',
  draft: 'Draft',
  stale: 'Out of date',
  dismissed: 'Dismissed',
  open: 'In review',
  archived: 'Archived',
  ...PROGRESS_LABEL,
  due_soon: 'Due soon',
  not_assigned: 'Not assigned',
  passed: 'Passed',
  failed: 'Not passed',
}

/** Where a conversation came from (BrandSource) */
export const SOURCE_LABEL: Record<SourceKind, string> = {
  slack: 'Slack',
  teams: 'Microsoft Teams',
  meeting: 'Meeting',
  zoom: 'Zoom',
  google_meet: 'Google Meet',
  transcript: 'Uploaded transcript',
}

/** A meeting's state as people see it: its status, or what became of its transcript */
export type MeetingState = Meeting['status'] | 'no_transcript' | 'transcript_deleted' | 'not_transcribed'
export const MEETING_STATE_LABEL: Record<MeetingState, string> = {
  requested: 'Sending',
  joining: 'Joining',
  waiting_room: 'In waiting room',
  recording: 'Recording',
  processing: 'Transcribing',
  done: 'Transcribed',
  failed: 'Didn’t join',
  left: 'Removed',
  cancelled: 'Discarded',
  no_transcript: 'No transcript',
  transcript_deleted: 'Transcript deleted',
  not_transcribed: 'Not transcribed',
}
export function meetingState(m: Pick<Meeting, 'status' | 'conversationId' | 'transcriptDeletedAt'> & { recording?: boolean }): MeetingState {
  if (m.transcriptDeletedAt && m.status !== 'cancelled') return 'transcript_deleted'
  if (m.recording && m.status === 'failed') return 'not_transcribed'
  if (m.status === 'done' && !m.conversationId) return 'no_transcript'
  return m.status
}
