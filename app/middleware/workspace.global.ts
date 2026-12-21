import { SIGN_IN_PATHS } from '~/config/theme'

/*
 * Every page except sign-in, password reset, unsubscribe and invitations needs a signed-in user
 * with a workspace (with the demo entrance on, a visitor who isn't signed in is signed in as the
 * demo account). Runs in the browser only (the app is client-rendered), before the page's setup,
 * so pages can assume the workspace is loaded.
 */
const PUBLIC = new Set(['/login', '/forgot-password'])

export default defineNuxtRouteMiddleware(async (to) => {
  // The page's code, and the app's frame around it, download while the session and workspace load
  // below instead of after them: the frame is otherwise fetched only when it's first drawn
  void preloadRouteComponents(to)
  if (!SIGN_IN_PATHS.test(to.path)) void import('~/layouts/default.vue')
  const auth = useAuth()
  if (!auth.ready.value) await auth.refresh()

  // invitations, reset links and unsubscribe links work whether or not someone is signed in
  if (to.path.startsWith('/invite/') || to.path === '/reset-password' || to.path === '/unsubscribe' || to.path === '/verify' || to.path.startsWith('/verify/')) return
  if (PUBLIC.has(to.path)) {
    if (auth.user.value) return navigateTo(safeNext(to.query.next))
    return
  }
  if (!auth.user.value) {
    // The demo entrance: visitors use the shared demo account instead of signing in. A link from an
    // email (?workspace=) is for one person, who signs in instead.
    const failed = useRuntimeConfig().public.demo && !to.query.workspace ? await auth.enterDemo() : 'signed out'
    if (failed) return navigateTo({ path: '/login', query: to.fullPath === '/' ? {} : { next: to.fullPath } })
  }

  const ws = useSopee()
  await ws.ensureLoaded()
  if (ws.status.value === 'error') return // the layout shows the error with a retry
  const hasWorkspace = !!ws.memberships.value?.length
  if (!hasWorkspace && to.path !== '/onboarding') return navigateTo('/onboarding')
  if (hasWorkspace && to.path === '/onboarding' && to.query.new !== '1') return navigateTo('/')

  // Links in emails name the workspace they're about, so they open there whichever one was open last
  if (typeof to.query.workspace === 'string') {
    const wanted = to.query.workspace
    if (wanted !== ws.orgId.value && ws.memberships.value?.some((m) => m.orgId === wanted)) await ws.switchOrg(wanted)
    const { workspace: _, ...query } = to.query
    return navigateTo({ path: to.path, query, hash: to.hash }, { replace: true })
  }
})
