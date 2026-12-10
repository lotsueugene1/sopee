/** After hydration (never during it): adopt the browser's time zone and keep relative times fresh. */
export default defineNuxtPlugin(() => {
  onNuxtReady(() => {
    syncLocalTimeZone()
    const now = useNow()
    now.value = Date.now()
    setInterval(() => (now.value = Date.now()), 60_000)
  })
})
