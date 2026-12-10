/** A post-login destination: only same-site paths, never a protocol-relative or absolute URL (open-redirect guard). */
export function safeNext(next: unknown): string {
  const n = typeof next === 'string' ? next : ''
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '/'
}
