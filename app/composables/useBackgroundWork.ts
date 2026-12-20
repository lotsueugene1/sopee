/*
 * Runs the workspace's due background work while someone has Sopee open: every minute, only in a
 * visible tab. Deployed with the scheduled workflow (infra/aws.yaml), work also runs with nobody
 * signed in; locally, this is what runs it. Claiming is atomic, so open tabs and the workflow never
 * do the same work twice.
 */
const EVERY_MS = 60_000

export function useBackgroundWork() {
  if (import.meta.server) return
  const sopee = useSopee()
  let timer: ReturnType<typeof setInterval> | undefined
  let running = false

  async function tick() {
    if (running || document.visibilityState !== 'visible' || !sopee.orgId.value) return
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
