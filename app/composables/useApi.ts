/**
 * Calls this app's own server routes as the signed-in user: the session's JWT goes along as a
 * Bearer token, and the server checks it against the workspace before doing anything.
 */
export async function api<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const { data } = await (await backend()).auth.getSession()
  const token = (data?.session as { access_token?: string } | null)?.access_token
  return $fetch<T>(path, {
    method: body ? 'POST' : 'GET',
    ...(body ? { body } : {}),
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })
}

/**
 * The sentence the server wrote for people, from the JSON it answered a failed call with; null when
 * it wrote none. Nitro answers "Server Error" for a failure nobody wrote a sentence for, and what a
 * proxy answers instead of the server isn't JSON at all: the page's own sentence says more then.
 */
export function serverSentence(body: unknown): string | null {
  const said = (body as { statusMessage?: unknown } | null | undefined)?.statusMessage
  return typeof said === 'string' && said.trim() && said !== 'Server Error' ? said : null
}

/** The sentence to show for a failed api() call. */
export function apiError(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  const err = e as { data?: unknown; status?: number }
  if (err?.status === undefined && !err?.data) return 'Could not reach the server. Check your connection and try again.'
  // Never the HTTP status's name ("Internal Server Error"): it names the status, it tells people nothing
  return serverSentence(err.data) ?? fallback
}

/**
 * Downloads a file from a server route that needs the caller's session (exports, reports): the
 * browser saves it under the name the server gives.
 */
export async function downloadFile(path: string): Promise<void> {
  const { data } = await (await backend()).auth.getSession()
  const token = (data?.session as { access_token?: string } | null)?.access_token
  const res = await fetch(path, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { statusMessage?: string; message?: string } | null
    throw Object.assign(new Error(body?.statusMessage ?? 'Download failed'), { status: res.status, data: body })
  }
  const blob = await res.blob()
  const disposition = res.headers.get('content-disposition') ?? ''
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1] ?? /filename="([^"]+)"/i.exec(disposition)?.[1] ?? 'download')
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
