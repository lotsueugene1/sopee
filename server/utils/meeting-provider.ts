import { recallProvider } from '../meeting-providers/recall'
import type { MeetingProvider } from '../meeting-providers/types'

export type { JoinRequest, MeetingProvider, ProviderEvent, ProviderTranscript } from '../meeting-providers/types'

/*
 * The notetaker's recording service, behind one interface. Sopee's routes, webhook handler and
 * transcript import only use this; nothing outside server/meeting-providers/ knows which
 * vendor records the call. To move to other infrastructure (your own bots, another vendor),
 * add an adapter there, register it below and set MEETING_PROVIDER. Each meeting remembers the
 * provider that recorded it, so meetings already recorded keep working through the change.
 */

const PROVIDERS: Record<string, MeetingProvider> = {
  [recallProvider.id]: recallProvider,
}

/**
 * The provider for a meeting already recorded (by its stored id), or the one new meetings use
 * (MEETING_PROVIDER, default recall). Throws for an id with no adapter.
 */
export function meetingProvider(id?: string | null): MeetingProvider {
  const key = (id ?? process.env.MEETING_PROVIDER ?? 'recall').trim()
  const p = PROVIDERS[key]
  if (!p) throw createError({ statusCode: 500, statusMessage: `No meeting provider named "${key}"` })
  return p
}

export const isMeetingProvider = (id: string) => Object.hasOwn(PROVIDERS, id)
