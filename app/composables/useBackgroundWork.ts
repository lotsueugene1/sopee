/*
 * Runs the workspace's due background work (reading new conversations for decisions) while
 * someone has Sopee open: every minute, only in a visible tab, and only when a conversation
 * source is connected. Until jobs move to a scheduler (see the follow-ups list), this is what
 * runs them; claiming is atomic, so several open tabs never do the same work twice.
 */
const EVERY_MS = 60_000

export function useBackgroundWork() {
  if (import.meta.server) return
  const sopee = useSopee()
  const listening = computed(() => sopee.integrations.value.some((i) => ['slack', 'teams', 'notetaker'].includes(i.provider) && i.status === 'connected'))
  let timer: ReturnType<typeof setInterval> | undefined
  let running = false

  async function tick() {
    if (running || document.visibilityState !== 'visible' || !listening.value || !sopee.orgId.value) return
    running = true
    try {
      await sopee.runJobs(false)
    } finally {
      running = false
    }
  }
  onMounted(() => {
    timer = setInterval(tick, EVERY_MS)
    // A first look shortly after opening, without slowing the page down
    setTimeout(tick, 5_000)
  })
  onBeforeUnmount(() => clearInterval(timer))
}
