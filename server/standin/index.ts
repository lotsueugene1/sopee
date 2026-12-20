import { randomBytes } from 'node:crypto'
import type { H3Event } from 'h3'
import { GOOGLE_ACCOUNT, GOOGLE_DOCS, NOTION_PAGES, NOTION_WORKSPACE } from './content'

/*
 * Stand-ins for Google and Notion, answering at the paths and in the shapes they document, so
 * Sopee's real connect and import code runs while developing without their credentials. Mounted
 * only by the dev server (nuxt.config, $development); server/utils/app-hosts.ts points Sopee here.
 */

type Group = 'google' | 'notion'
const NAME: Record<Group, string> = { google: 'Google', notion: 'Notion' }
/** How long an access token lasts: Google's hour; Notion's don't expire */
const LIFETIME: Record<Group, number | null> = { google: 3599, notion: null }

interface Code { g: Group; k: 'c'; r: string; x: number; n: string }
interface Token { g: Group; k: 'a' | 'r'; x: number | null; n: string }
const enc = (o: object) => `test_${Buffer.from(JSON.stringify(o)).toString('base64url')}`
function dec<T>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw.startsWith('test_')) return null
  try { return JSON.parse(Buffer.from(raw.slice(5), 'base64url').toString('utf8')) as T } catch { return null }
}
const used = new Set<string>()
const revoked = new Set<string>()

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const sameOrigin = (event: H3Event, url: string) => {
  try { return new URL(url).origin === getRequestURL(event).origin } catch { return false }
}
const fail = (event: H3Event, status: number, body: unknown) => {
  setResponseStatus(event, status)
  return body
}
const UNAUTHORIZED: Record<Group, unknown> = {
  google: { error: { code: 401, message: 'Request had invalid authentication credentials.', status: 'UNAUTHENTICATED' } },
  notion: { object: 'error', status: 401, code: 'unauthorized', message: 'API token is invalid.' },
}

function consentPage(event: H3Event, group: Group) {
  const q = getQuery(event)
  const redirect = String(q.redirect_uri ?? '')
  if (q.client_id !== `test_${group}_client` || !sameOrigin(event, redirect)) return fail(event, 400, 'Unknown client_id or redirect_uri.')
  const hidden = ['redirect_uri', 'state', 'client_id'].map((k) => `<input type="hidden" name="${k}" value="${esc(String(q[k] ?? ''))}">`).join('')
  const what = group === 'google' ? `Sopee wants to see the Google Docs that ${esc(GOOGLE_ACCOUNT.emailAddress)} can open.` : `Sopee wants to read the pages you share from ${esc(NOTION_WORKSPACE.name)}: ${NOTION_PAGES.map((p) => esc(p.title)).join(', ')}.`
  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${NAME[group]} stand-in</title>
<style>body{font:14px/1.45 system-ui,sans-serif;background:#f4f4f5;color:#18181b;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:24px;width:min(420px,92vw)}h1{font-size:17px;margin:0 0 6px}p{color:#52525b;margin:0 0 14px}.go{display:flex;gap:8px;justify-content:flex-end}button{font:inherit;padding:7px 14px;border-radius:7px;border:1px solid #d4d4d8;background:#fff;cursor:pointer}button[value=allow]{background:#18181b;color:#fff;border-color:#18181b}</style></head>
<body><main><h1>${NAME[group]} stand-in</h1><p>Sopee is running locally without ${NAME[group]}’s credentials, so this page stands in for its sign-in. Nothing here reaches ${NAME[group]}.</p><p>${what}</p>
<form method="get" action="consent">${hidden}<div class="go"><button name="decision" value="deny">Cancel</button><button name="decision" value="allow">Allow</button></div></form></main></body></html>`
}

function consentAnswer(event: H3Event, group: Group) {
  const q = getQuery(event)
  const redirect = String(q.redirect_uri ?? '')
  if (q.client_id !== `test_${group}_client` || !sameOrigin(event, redirect)) return fail(event, 400, 'Unknown client_id or redirect_uri.')
  const back = new URL(redirect)
  if (q.state) back.searchParams.set('state', String(q.state))
  if (q.decision !== 'allow') back.searchParams.set('error', 'access_denied')
  else back.searchParams.set('code', enc({ g: group, k: 'c', r: redirect, x: Date.now() + 10 * 60_000, n: randomBytes(6).toString('hex') } satisfies Code))
  return sendRedirect(event, back.toString(), 302)
}

async function tokenAnswer(event: H3Event, group: Group) {
  const raw = (await readRawBody(event)) ?? ''
  const form: Record<string, string> = getHeader(event, 'content-type')?.includes('json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw))
  const basic = getHeader(event, 'authorization')?.match(/^Basic (.+)$/)?.[1]
  const [id, secret] = basic ? Buffer.from(basic, 'base64').toString('utf8').split(':') : [form.client_id, form.client_secret]
  if (id !== `test_${group}_client` || secret !== `test_${group}_secret`) return fail(event, 401, { error: 'invalid_client' })
  if (form.grant_type === 'authorization_code') {
    const code = dec<Code>(form.code)
    if (!code || code.k !== 'c' || code.g !== group || code.x < Date.now() || code.r !== form.redirect_uri || used.has(form.code!)) return fail(event, 400, { error: 'invalid_grant' })
    used.add(form.code!)
  } else if (form.grant_type === 'refresh_token') {
    const r = dec<Token>(form.refresh_token)
    if (!r || r.k !== 'r' || r.g !== group || revoked.has(form.refresh_token!)) return fail(event, 400, { error: 'invalid_grant' })
  } else {
    return fail(event, 400, { error: 'unsupported_grant_type' })
  }
  const life = LIFETIME[group]
  const access = enc({ g: group, k: 'a', x: life ? Date.now() + life * 1000 : null, n: randomBytes(6).toString('hex') } satisfies Token)
  const refresh = form.grant_type === 'refresh_token' ? form.refresh_token : enc({ g: group, k: 'r', x: null, n: randomBytes(6).toString('hex') } satisfies Token)
  if (group === 'google') return { access_token: access, expires_in: life, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/drive.readonly', refresh_token: refresh }
  return { access_token: access, token_type: 'bearer', bot_id: 'standin-notion-bot', workspace_id: NOTION_WORKSPACE.id, workspace_name: NOTION_WORKSPACE.name, workspace_icon: null, owner: { type: 'user' } }
}

function signedIn(event: H3Event, group: Group): boolean {
  const raw = getHeader(event, 'authorization')?.replace(/^Bearer /, '')
  const tok = dec<Token>(raw)
  return !!tok && tok.k === 'a' && tok.g === group && !revoked.has(raw!) && (tok.x == null || tok.x > Date.now())
}

// Notion's blocks, each with its children reachable by the block's id
const notionChildren = new Map<string, unknown[]>()
const strip = (b: any): unknown => {
  const { _children, ...rest } = b
  if (_children) notionChildren.set(b.id, _children)
  return rest
}
for (const p of NOTION_PAGES) notionChildren.set(p.id, p.blocks)
const notionPage = (p: (typeof NOTION_PAGES)[number]) => ({
  object: 'page', id: p.id, url: `https://www.notion.so/${p.id.replace(/-/g, '')}`, last_edited_time: p.last_edited_time, archived: false, in_trash: false,
  parent: { type: 'workspace', workspace: true }, properties: { title: { id: 'title', type: 'title', title: [{ type: 'text', plain_text: p.title }] } },
})

export default defineEventHandler(async (event) => {
  const url = getRequestURL(event)
  const [, , group, key, ...rest] = url.pathname.split('/') as [string, string, Group, string, ...string[]]
  const path = `/${rest.join('/')}`
  const method = event.method
  if (group !== 'google' && group !== 'notion') return fail(event, 404, 'No stand-in here')

  if (method === 'GET' && path.endsWith('/consent')) return consentAnswer(event, group)
  if (method === 'GET' && ((group === 'google' && key === 'accounts' && path === '/o/oauth2/v2/auth') || (group === 'notion' && path === '/v1/oauth/authorize'))) return consentPage(event, group)
  if (method === 'POST' && ((group === 'google' && key === 'oauth' && path === '/token') || (group === 'notion' && path === '/v1/oauth/token'))) return tokenAnswer(event, group)
  if (method === 'POST' && group === 'google' && key === 'oauth' && path === '/revoke') {
    const token = String(getQuery(event).token ?? '')
    revoked.add(token)
    return {}
  }

  if (!signedIn(event, group)) return fail(event, 401, UNAUTHORIZED[group])

  if (group === 'google' && key === 'drive') {
    if (path === '/drive/v3/about') return { user: GOOGLE_ACCOUNT }
    if (path === '/drive/v3/files') {
      const q = String(getQuery(event).q ?? '')
      const wanted = /name contains '((?:[^'\\]|\\.)*)'/.exec(q)?.[1]?.replace(/\\(.)/g, '$1').toLowerCase() ?? ''
      const files = GOOGLE_DOCS.filter((d) => d.name.toLowerCase().includes(wanted)).sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
      return { files: files.map((d) => ({ id: d.id, name: d.name, modifiedTime: d.modifiedTime, webViewLink: `https://docs.google.com/document/d/${d.id}/edit` })) }
    }
    const file = /^\/drive\/v3\/files\/([\w-]+)(\/export)?$/.exec(path)
    const doc = file && GOOGLE_DOCS.find((d) => d.id === file[1])
    if (!doc) return fail(event, 404, { error: { code: 404, message: 'File not found.', status: 'NOT_FOUND' } })
    if (file[2]) {
      setHeader(event, 'content-type', 'text/markdown; charset=utf-8')
      return doc.markdown
    }
    return { id: doc.id, name: doc.name, mimeType: 'application/vnd.google-apps.document', webViewLink: `https://docs.google.com/document/d/${doc.id}/edit` }
  }

  if (group === 'notion') {
    if (method === 'POST' && path === '/v1/search') {
      const body = (await readBody<{ query?: string }>(event)) ?? {}
      const wanted = (body.query ?? '').toLowerCase()
      return { object: 'list', results: NOTION_PAGES.filter((p) => p.title.toLowerCase().includes(wanted)).map(notionPage), has_more: false, next_cursor: null }
    }
    const page = /^\/v1\/pages\/([0-9a-f-]+)$/.exec(path)
    if (page) {
      const p = NOTION_PAGES.find((x) => x.id === page[1])
      return p ? notionPage(p) : fail(event, 404, { object: 'error', status: 404, code: 'object_not_found', message: 'Could not find page.' })
    }
    const kids = /^\/v1\/blocks\/([0-9a-f-]+)\/children$/.exec(path)
    if (kids) {
      const all = notionChildren.get(kids[1]!)
      if (!all) return fail(event, 404, { object: 'error', status: 404, code: 'object_not_found', message: 'Could not find block.' })
      const size = Math.min(100, Number(getQuery(event).page_size) || 100)
      const start = Number(getQuery(event).start_cursor ?? 0) || 0
      const slice = all.slice(start, start + size)
      const more = start + size < all.length
      return { object: 'list', results: slice.map(strip), has_more: more, next_cursor: more ? String(start + size) : null }
    }
  }
  return fail(event, 404, { error: 'The stand-in doesn’t answer this path' })
})
