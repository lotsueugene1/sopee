import type { SourceDocument } from '#shared/integrations'

export interface Imported { title: string; markdown: string; url: string | null; warnings: string[] }

export interface DocSource {
  list: (token: string, query: string) => Promise<SourceDocument[]>
  read: (token: string, id: string) => Promise<Imported>
}

/** What the app answered, sorted into what Sopee does about it */
export class SourceError extends Error {
  constructor(readonly kind: 'revoked' | 'not_found' | 'too_large' | 'failed', message: string) {
    super(message)
  }
}

export async function sourceFetch(url: string, init: RequestInit & { token: string }): Promise<Response> {
  const { token, ...rest } = init
  const r = await fetch(url, { ...rest, headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(rest.headers as Record<string, string>) } })
  if (r.ok) return r
  if (r.status === 401) throw new SourceError('revoked', 'access revoked')
  if (r.status === 403 || r.status === 404) throw new SourceError('not_found', 'not found')
  throw new SourceError('failed', `answered ${r.status}`)
}
