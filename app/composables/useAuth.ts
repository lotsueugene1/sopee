export interface SessionUser {
  id: string
  email: string
  name: string
}

/** Errors the SDK returns as { error }: show a plain sentence, log the rest. */
const FRIENDLY: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'That email and password do not match.',
  USER_ALREADY_EXISTS: 'An account with that email already exists. Sign in instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with that email already exists. Sign in instead.',
  PASSWORD_TOO_SHORT: 'Use at least 8 characters for your password.',
  INVALID_EMAIL: 'Enter a valid email address.',
  INVALID_ORIGIN: 'This site is not allowed to sign in to the backend yet.',
  INVALID_TOKEN: 'This reset link has expired or was already used.',
  TOKEN_EXPIRED: 'This reset link has expired.',
  INVALID_PASSWORD: 'Your current password isn’t right.',
  PASSWORD_TOO_LONG: 'Use at most 128 characters for your password.',
}

function friendly(error: { code?: string; message?: string; status?: number } | null | undefined): string | null {
  if (!error) return null
  if (error.message) console.warn('[auth]', error.code, error.message)
  if (error.status === 0) return 'Could not reach the server. Check your connection and try again.'
  return (error.code && FRIENDLY[error.code]) || 'Something went wrong. Try again in a moment.'
}

export function useAuth() {
  const user = useState<SessionUser | null>('auth-user', () => null)
  const ready = useState<boolean>('auth-ready', () => false)

  async function refresh() {
    try {
      const { data } = await (await backend()).auth.getSession()
      const u = data?.session?.user as SessionUser | undefined
      user.value = u ? { id: u.id, email: u.email, name: u.name || u.email.split('@')[0]! } : null
    } catch (e) {
      console.warn('[auth] session check failed', e)
      user.value = null
    } finally {
      ready.value = true
    }
  }

  async function signIn(email: string, password: string): Promise<string | null> {
    const { error } = await (await backend()).auth.signIn.email({ email, password })
    if (!error) {
      useSopee().reset()
      await refresh()
    }
    return friendly(error)
  }

  async function signUp(name: string, email: string, password: string): Promise<string | null> {
    const { error } = await (await backend()).auth.signUp.email({ email, password, name })
    if (error) return friendly(error)
    return signIn(email, password)
  }

  /** Emails a reset link that opens /reset-password?token=…; says nothing about whether the account exists. */
  async function requestPasswordReset(email: string): Promise<string | null> {
    const { error } = await (await backend()).auth.requestPasswordReset({ email, redirectTo: `${window.location.origin}/reset-password` })
    return friendly(error)
  }

  async function resetPassword(token: string, newPassword: string): Promise<string | null> {
    const { error } = await (await backend()).auth.resetPassword({ token, newPassword })
    return friendly(error)
  }

  /** Changes the signed-in user's password; `signOutOthers` ends their sessions on other devices */
  async function changePassword(currentPassword: string, newPassword: string, signOutOthers = false): Promise<string | null> {
    const { error } = await (await backend()).auth.changePassword({ currentPassword, newPassword, revokeOtherSessions: signOutOthers })
    return friendly(error)
  }

  /**
   * Opens Sopee as the shared demo account, without signing in (server/api/demo/enter.post.ts).
   * If its sign-in doesn't work (a visitor changed the password), asks the server to repair it once.
   */
  async function enterDemo(): Promise<string | null> {
    const ask = (repair: boolean) => $fetch<{ email: string; password: string; orgId: string | null }>('/api/demo/enter', { method: 'POST', body: { repair } })
    try {
      let login = await ask(false)
      let error = await signIn(login.email, login.password)
      if (error) {
        login = await ask(true)
        error = await signIn(login.email, login.password)
      }
      if (!error && login.orgId) localStorage.setItem(ORG_KEY, login.orgId)
      return error
    } catch (e) {
      console.warn('[auth] demo entrance failed', e)
      return 'The demo couldn’t open. Try again in a moment.'
    }
  }

  async function signOut() {
    await (await backend()).auth.signOut()
    useSopee().reset()
    user.value = null
    await navigateTo('/login')
  }

  return { user, ready, refresh, signIn, signUp, signOut, changePassword, requestPasswordReset, resetPassword, enterDemo }
}
