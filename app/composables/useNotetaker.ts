import { isLive } from '#shared/meetings'

export interface NotetakerBlock {
  title: string
  body: string
  action?: { label: string; to: string }
}

/**
 * Whether this workspace can send the meeting notetaker right now, and why not. A Sopee that
 * hasn't been connected to a recording service doesn't offer the notetaker at all, so nothing
 * about it shows there; recordings and transcripts are added from Meetings either way.
 */
export function useNotetaker() {
  const sopee = useSopee()
  const { byId, loadSetup, setupError } = useIntegrations()
  const row = computed(() => byId('notetaker')!)

  /** Whether this Sopee offers the notetaker: false while still checking, too */
  const offered = computed(() => !!row.value.setup?.available)

  const blocked = computed<NotetakerBlock | null>(() => {
    const r = row.value
    const admin = sopee.isAdmin.value
    if (!offered.value) return null // not offered here, or still checking
    if (r.connection?.status !== 'connected') {
      return {
        title: 'The meeting notetaker is switched off',
        body: admin ? 'Switch it on in Integrations, then send it to a Zoom, Google Meet or Teams call from here.' : 'An owner or admin can switch it on in Integrations.',
        action: admin ? { label: 'Switch it on', to: '/integrations/notetaker' } : undefined,
      }
    }
    if (sopee.org.value.handlesPhi && r.setup && !r.setup.baa) {
      return {
        title: 'Paused: this workspace handles health information',
        body: 'No business associate agreement covers the notetaker’s recording service on this Sopee deployment yet, so it can’t record meetings for this workspace.',
        action: admin ? { label: 'Meeting privacy settings', to: '/settings?tab=organization' } : undefined,
      }
    }
    return null
  })

  const live = computed(() => sopee.meetings.value.filter((m) => isLive(m.status)))
  return { row, offered, blocked, live, loadSetup, setupError }
}
