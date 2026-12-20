import type { NotificationKind, NotificationLike } from '#shared/notifications'

/*
 * The signed-in person's notifications in the open workspace. Only their own: the access rules show
 * nobody else's. Kept 30 days; the newest 1,000 are listed. While Sopee is open the list is checked
 * every minute, only in a visible tab, as background work is.
 */

export interface Notice extends NotificationLike {
  id: string
  link: string
  createdAt: string
  readAt: string | null
}

const EVERY_MS = 60_000
const KEEP_DAYS = 30
const MOST = 1000

export function useNotifications() {
  const sopee = useSopee()
  const items = useState<Notice[]>('notifications:items', () => [])
  const loadedFor = useState<string | null>('notifications:org', () => null)
  const error = useState<string | null>('notifications:error', () => null)
  /** Goes up when a check finds new unread ones after the first load, for screen readers to hear */
  const arrivals = useState<number>('notifications:arrivals', () => 0)
  const unread = computed(() => items.value.filter((n) => !n.readAt).length)

  async function load() {
    const orgId = sopee.orgId.value
    if (!orgId) {
      items.value = []
      loadedFor.value = null
      return
    }
    const db = await backend()
    const since = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString()
    const { data, error: e } = await db.from('notification')
      .select('id, kind, event, ref, title, actor_label, detail, link, created_at, read_at')
      .eq('org_id', orgId).gte('created_at', since).order('created_at', { ascending: false }).limit(MOST)
    // A workspace switched while this was loading keeps its own list
    if (orgId !== sopee.orgId.value) return
    if (e) {
      error.value = 'Could not load your notifications.'
      return
    }
    error.value = null
    const known = loadedFor.value === orgId ? new Set(items.value.map((n) => n.id)) : null
    loadedFor.value = orgId
    items.value = (data ?? []).map((r) => ({
      id: r.id, kind: r.kind as NotificationKind, event: r.event, ref: r.ref, title: r.title, actorLabel: r.actor_label,
      detail: (r.detail ?? {}) as Notice['detail'], link: r.link, createdAt: r.created_at, readAt: r.read_at,
    }))
    if (known && items.value.some((n) => !n.readAt && !known.has(n.id))) arrivals.value++
  }

  /** Marks some read or unread; the list changes at once and goes back if saving fails */
  async function mark(ids: string[], read: boolean): Promise<string | null> {
    if (!ids.length) return null
    const at = read ? new Date().toISOString() : null
    const before = new Map(items.value.filter((n) => ids.includes(n.id)).map((n) => [n.id, n.readAt]))
    items.value = items.value.map((n) => (ids.includes(n.id) ? { ...n, readAt: at } : n))
    const db = await backend()
    const { error: e } = await db.from('notification').update({ read_at: at }).in('id', ids)
    if (e) {
      items.value = items.value.map((n) => (before.has(n.id) ? { ...n, readAt: before.get(n.id) ?? null } : n))
      return read ? 'Could not mark it as read.' : 'Could not mark it as unread.'
    }
    return null
  }
  const markAllRead = () => mark(items.value.filter((n) => !n.readAt).map((n) => n.id), true)

  /** Keeps the list current while it's on screen: on opening, on switching workspace, and every minute */
  function watchList() {
    if (import.meta.server) return
    let timer: ReturnType<typeof setInterval> | undefined
    const tick = () => {
      if (document.visibilityState === 'visible') void load()
    }
    onMounted(() => {
      void load()
      timer = setInterval(tick, EVERY_MS)
      document.addEventListener('visibilitychange', tick)
    })
    onBeforeUnmount(() => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    })
    watch(() => sopee.orgId.value, (id) => {
      if (id !== loadedFor.value) {
        items.value = []
        void load()
      }
    })
  }

  return { items: readonly(items), unread, arrivals: readonly(arrivals), error: readonly(error), load, mark, markAllRead, watchList }
}
