import type { Meeting, SourceKind } from '#shared/types/sopee'

/*
 * What things are called on screen, in one place, so a pill and the filter for it always say the
 * same thing.
 */

/** Decision and change statuses (UiStatusPill) */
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
export type MeetingState = Meeting['status'] | 'no_transcript' | 'transcript_deleted'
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
}
export function meetingState(m: Pick<Meeting, 'status' | 'conversationId' | 'transcriptDeletedAt'>): MeetingState {
  if (m.transcriptDeletedAt && m.status !== 'cancelled') return 'transcript_deleted'
  if (m.status === 'done' && !m.conversationId) return 'no_transcript'
  return m.status
}
