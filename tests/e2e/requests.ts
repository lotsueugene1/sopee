import type { Page } from '@playwright/test'

/** The signed-in browser's backend token */
export function tokenOf(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { amplifyBackendUrl, amplifyBackendPublishableKey } = (window as any).__NUXT__.config.public
    const res = await fetch(`${amplifyBackendUrl}/auth/token`, { headers: { apikey: amplifyBackendPublishableKey }, credentials: 'include' })
    return (await res.json()).token
  })
}

export function subjectOf(token: string): string {
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')).sub
}

/** The database's own answer through its Data API, where row level security decides (`path` is after /rest/) */
export function dataApi(page: Page, token: string, path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}) {
  return page.evaluate(async ([bearer, path, method, body]) => {
    const { amplifyBackendUrl, amplifyBackendPublishableKey } = (window as any).__NUXT__.config.public
    const res = await fetch(`${amplifyBackendUrl}/rest/${path}`, {
      method,
      headers: { apikey: amplifyBackendPublishableKey, authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.text() }
  }, [token, path, method, body] as const)
}

/** The app's own server route, as the signed-in browser calls it: a POST with `body`, else a GET */
export async function ask(page: Page, path: string, token?: string, body?: Record<string, unknown>) {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {}
  const res = body ? await page.request.post(path, { headers, data: body }) : await page.request.get(path, { headers })
  return { status: res.status(), body: await res.text() }
}
