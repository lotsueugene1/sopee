import { isLive } from '#shared/meetings'

export interface NotetakerBlock {
  title: string
  body: string
  action?: { label: string; to: string }
}

/** Whether this workspace can send the meeting notetaker right now, and why not. */
/** `recordings`: whether this Sopee can transcribe recordings, so the notice can offer them */
export function useNotetaker(recordings?: Ref<boolean>) {
  const sopee = useSopee()
  const { byId, loadSetup, setupError } = useIntegrations()
  const row = computed(() => byId('notetaker')!)

  const blocked = computed<NotetakerBlock | null>(() => {
    const r = row.value
    const admin = sopee.isAdmin.value
    if (r.setup && !r.setup.available) {
      return { title: 'The meeting notetaker isn’t available yet', body: `This Sopee deployment hasn’t been connected to a recording service. You can still add ${recordings?.value ? 'recordings and transcripts' : 'transcripts saved'} from your meeting app.` }
    }
    if (!r.setup && !r.connection) return null // still checking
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
  return { row, blocked, live, loadSetup, setupError }
}
