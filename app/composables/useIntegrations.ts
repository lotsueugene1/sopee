import { PROVIDERS, type DocumentSource, type IntegrationProvider, type SourceDocument } from '#shared/integrations'

export interface ProviderSetup {
  available: boolean
  /** Notetaker only: a BAA covers its recording service on this deployment */
  baa?: boolean
}
export type ConnectionState = 'connected' | 'attention' | 'available' | 'unavailable'

/** Joins the provider catalogue with this workspace's connections and this deployment's setup. */
export function useIntegrations() {
  const sopee = useSopee()
  const setup = useState<Record<string, ProviderSetup> | null>('integrations:setup', () => null)
  const setupError = useState<string | null>('integrations:setup-error', () => null)

  async function loadSetup(force = false) {
    if (setup.value && !force) return
    try {
      setup.value = await api<Record<string, ProviderSetup>>(`/api/integrations/setup?orgId=${sopee.orgId.value}`)
      setupError.value = null
    } catch (e) {
      setupError.value = apiError(e, 'Could not check which integrations are available.')
    }
  }

  const rows = computed(() => PROVIDERS.map((p) => {
    const connection = sopee.integrations.value.find((i) => i.provider === p.id) ?? null
    const s = setup.value?.[p.id] ?? null
    const state: ConnectionState = connection ? (connection.status === 'connected' ? 'connected' : 'attention') : s?.available ? 'available' : 'unavailable'
    return { ...p, connection, setup: s, state, channels: sopee.channels.value.filter((c) => c.provider === p.id) }
  }))
  const byId = (id: IntegrationProvider) => rows.value.find((r) => r.id === id)

  async function connect(id: IntegrationProvider): Promise<string | null> {
    try {
      const r = await api<{ url?: string; connected?: boolean }>(`/api/integrations/${id}/start`, { orgId: sopee.orgId.value })
      if (r.url) {
        window.location.assign(r.url)
        return null
      }
      await sopee.refresh()
      return null
    } catch (e) {
      return apiError(e, 'Could not start connecting.')
    }
  }
  async function disconnect(id: IntegrationProvider): Promise<string | null> {
    try {
      await api(`/api/integrations/${id}/disconnect`, { orgId: sopee.orgId.value })
      await sopee.refresh()
      return null
    } catch (e) {
      return apiError(e, 'Could not disconnect.')
    }
  }
  async function syncChannels(id: 'slack'): Promise<{ error: string | null; count?: number; added?: number }> {
    try {
      const r = await api<{ count: number; added: number }>(`/api/integrations/${id}/channels`, { orgId: sopee.orgId.value })
      await sopee.refresh()
      return { error: null, ...r }
    } catch (e) {
      return { error: apiError(e, 'Could not load channels.') }
    }
  }

  /** Documents the connected account can open, for importing one */
  async function listDocuments(id: DocumentSource, query: string): Promise<{ error: string | null; documents: SourceDocument[] }> {
    try {
      const r = await api<{ documents: SourceDocument[] }>(`/api/integrations/${id}/documents`, { orgId: sopee.orgId.value, query })
      return { error: null, documents: r.documents }
    } catch (e) {
      return { error: apiError(e, 'Could not load the documents.'), documents: [] }
    }
  }
  async function importDocument(id: DocumentSource, documentId: string): Promise<{ error: string | null; doc?: { title: string; markdown: string; url: string | null; warnings: string[] } }> {
    try {
      return { error: null, doc: await api(`/api/integrations/${id}/import`, { orgId: sopee.orgId.value, id: documentId }) }
    } catch (e) {
      await sopee.refresh()
      return { error: apiError(e, 'Could not import that document.') }
    }
  }

  return { rows, byId, setup, setupError, loadSetup, connect, disconnect, syncChannels, listDocuments, importDocument }
}
