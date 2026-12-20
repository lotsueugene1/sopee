/*
 * Every page except sign-in, password reset and invitations needs a signed-in user with a workspace (with the demo
 * entrance on, a visitor who isn't signed in is signed in as the demo account). Runs in the
 * browser only (the app is client-rendered), before the page's setup, so pages can assume the
 * workspace is loaded.
 */
const PUBLIC = new Set(['/login', '/forgot-password'])

export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuth()
  if (!auth.ready.value) await auth.refresh()

  // invitations and reset links work whether or not someone is signed in
  if (to.path.startsWith('/invite/') || to.path === '/reset-password' || to.path === '/verify' || to.path.startsWith('/verify/')) return
  if (PUBLIC.has(to.path)) {
    if (auth.user.value) return navigateTo(safeNext(to.query.next))
    return
  }
  if (!auth.user.value) {
    // The demo entrance: visitors use the shared demo account instead of signing in
    const failed = useRuntimeConfig().public.demo ? await auth.enterDemo() : 'signed out'
    if (failed) return navigateTo({ path: '/login', query: to.fullPath === '/' ? {} : { next: to.fullPath } })
  }

  const ws = useSopee()
  await ws.ensureLoaded()
  if (ws.status.value === 'error') return // the layout shows the error with a retry
  const hasWorkspace = !!ws.memberships.value?.length
  if (!hasWorkspace && to.path !== '/onboarding') return navigateTo('/onboarding')
  if (hasWorkspace && to.path === '/onboarding' && to.query.new !== '1') return navigateTo('/')
})
