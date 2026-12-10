import type { H3Event } from 'h3'
import type { MeetingStatus, Utterance } from '#shared/meetings'

/* The contract every recording provider adapter implements. See server/utils/meeting-provider.ts. */

export interface JoinRequest {
  meetingUrl: string
  /** Sopee's meeting id, echoed back by the provider where it supports metadata */
  meetingId: string
  orgId: string
  /** Shown as the bot's name in the participant list; always says it is recording */
  botName: string
  /** Posted to everyone in the meeting chat on joining */
  announcement: string
  /** Where the provider sends live events (chat messages) for this bot */
  eventsUrl: string
  /** The provider deletes its copy of the media after this long even if Sopee never asks */
  retentionHours: number
}

/** A provider's webhook, translated into what Sopee acts on */
export type ProviderEvent =
  | { kind: 'status'; externalId: string; status?: MeetingStatus; detail?: string | null; at: string; recordingStarted?: boolean; callEnded?: boolean }
  /** The bot has finished and its recording (and maybe transcript) can be fetched */
  | { kind: 'finished'; externalId: string }
  | { kind: 'transcript_ready'; externalId: string }
  | { kind: 'transcript_failed'; externalId: string; detail: string }
  /** Someone wrote in the meeting chat */
  | { kind: 'chat'; externalId: string; from: string; text: string }
  | { kind: 'ignored'; reason: string }

export type ProviderTranscript =
  | { state: 'ready'; utterances: Utterance[]; startedAt: string | null }
  | { state: 'pending' }
  | { state: 'none'; reason: string }

export interface MeetingProvider {
  /** Stored on each meeting; never change it for an existing adapter */
  readonly id: string
  /** Shown to admins, e.g. on the Integrations page */
  readonly label: string
  /** Deployment variables still missing. Names only, never values */
  missingConfig(): string[]
  /**
   * Whether the operator has declared a signed BAA with this provider that covers recording
   * and transcription. Workspaces that handle PHI can't send the notetaker without it.
   */
  coveredByBaa(): boolean
  join(req: JoinRequest): Promise<{ externalId: string }>
  /** Takes the bot out of the call. Succeeds if it has already left */
  leave(externalId: string): Promise<void>
  /** Posts in the meeting chat */
  say(externalId: string, message: string): Promise<void>
  transcript(externalId: string): Promise<ProviderTranscript>
  /**
   * Deletes everything the provider stored for this bot (audio, video, transcript).
   * Returns false while the bot is still in the call, when deletion isn't possible yet.
   */
  deleteMedia(externalId: string): Promise<boolean>
  /** Checks a webhook's signature and returns its unique id, or null if it isn't authentic */
  verifyWebhook(event: H3Event, rawBody: string): { id: string } | null
  parseWebhook(body: unknown): ProviderEvent
  /** A plain-language reason for a failed call, for the meeting's status line */
  describeError(e: unknown): string
}

export class MeetingProviderError extends Error {
  constructor(readonly provider: string, readonly status: number, readonly body: string) {
    super(`${provider} responded ${status}`)
  }
}
