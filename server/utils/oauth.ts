import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { PROVIDERS, type IntegrationProvider } from '#shared/integrations'

/*
 * OAuth 2 authorization-code flow for each provider. Client IDs and secrets come from the
 * deployment's environment (aws amplifygen3 var set ... --secret); nothing here is per-workspace.
 */
export interface Tokens { access_token: string; refresh_token?: string; expires_in?: number; scope?: string; raw: Record<string, any> }
export interface Account { label: string; externalId: string | null; extra?: Record<string, unknown> }

interface OAuthProvider {
  authorize: string
  token: string
  scopes: string[]
  scopeSeparator?: string
  authorizeParams?: Record<string, string>
  /** How the client secret travels to the token endpoint */
  tokenAuth: 'body' | 'basic'
  tokenFormat: 'form' | 'json'
  clientIdVar: string
  clientSecretVar: string
  account: (t: Tokens) => Promise<Account>
  revoke?: (accessToken: string) => Promise<void>
}

const jwtClaims = (jwt?: string) => {
  try { return jwt ? JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString('utf8')) : {} } catch { return {} }
}
async function getJson(url: string, token: string) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } })
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`)
  return r.json() as Promise<any>
}

const google = (scopes: string[]): OAuthProvider => ({
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  scopes: ['openid', 'email', ...scopes],
  authorizeParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  tokenAuth: 'body', tokenFormat: 'form', clientIdVar: 'GOOGLE_CLIENT_ID', clientSecretVar: 'GOOGLE_CLIENT_SECRET',
  account: async (t) => {
    const c = jwtClaims(t.raw.id_token)
    return { label: c.email ?? 'Google account', externalId: c.sub ?? null }
  },
  revoke: async (token) => { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }) },
})

const microsoft = (scopes: string[]): OAuthProvider => ({
  authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  scopes: ['offline_access', 'User.Read', ...scopes],
  tokenAuth: 'body', tokenFormat: 'form', clientIdVar: 'MICROSOFT_CLIENT_ID', clientSecretVar: 'MICROSOFT_CLIENT_SECRET',
  account: async (t) => {
    const org = await getJson('https://graph.microsoft.com/v1.0/organization?$select=id,displayName', t.access_token).catch(() => null)
    const tenant = org?.value?.[0]
    if (tenant) return { label: tenant.displayName, externalId: tenant.id }
    const me = await getJson('https://graph.microsoft.com/v1.0/me?$select=id,userPrincipalName', t.access_token)
    return { label: me.userPrincipalName, externalId: me.id }
  },
})

export const OAUTH: Partial<Record<IntegrationProvider, OAuthProvider>> = {
  slack: {
    authorize: 'https://slack.com/oauth/v2/authorize',
    token: 'https://slack.com/api/oauth.v2.access',
    scopes: ['channels:read', 'channels:history', 'groups:read', 'groups:history', 'users:read', 'users:read.email'],
    scopeSeparator: ',',
    tokenAuth: 'body', tokenFormat: 'form', clientIdVar: 'SLACK_CLIENT_ID', clientSecretVar: 'SLACK_CLIENT_SECRET',
    account: async (t) => ({ label: t.raw.team?.name ?? 'Slack workspace', externalId: t.raw.team?.id ?? null, extra: { bot_user_id: t.raw.bot_user_id } }),
    revoke: async (token) => { await fetch('https://slack.com/api/auth.revoke', { method: 'POST', headers: { authorization: `Bearer ${token}` } }) },
  },
  notion: {
    authorize: 'https://api.notion.com/v1/oauth/authorize',
    token: 'https://api.notion.com/v1/oauth/token',
    scopes: [],
    authorizeParams: { owner: 'user' },
    tokenAuth: 'basic', tokenFormat: 'json', clientIdVar: 'NOTION_CLIENT_ID', clientSecretVar: 'NOTION_CLIENT_SECRET',
    account: async (t) => ({ label: t.raw.workspace_name ?? 'Notion workspace', externalId: t.raw.workspace_id ?? null, extra: { bot_id: t.raw.bot_id } }),
  },
  confluence: {
    authorize: 'https://auth.atlassian.com/authorize',
    token: 'https://auth.atlassian.com/oauth/token',
    scopes: ['read:confluence-content.all', 'write:confluence-content', 'read:confluence-space.summary', 'search:confluence', 'offline_access'],
    authorizeParams: { audience: 'api.atlassian.com', prompt: 'consent' },
    tokenAuth: 'body', tokenFormat: 'json', clientIdVar: 'ATLASSIAN_CLIENT_ID', clientSecretVar: 'ATLASSIAN_CLIENT_SECRET',
    account: async (t) => {
      const sites = await getJson('https://api.atlassian.com/oauth/token/accessible-resources', t.access_token)
      const site = sites?.[0]
      return { label: site?.name ?? 'Atlassian site', externalId: site?.id ?? null, extra: { site_url: site?.url } }
    },
  },
  google_docs: google(['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/documents']),
  google_calendar: google(['https://www.googleapis.com/auth/calendar.events.readonly']),
  teams: microsoft(['Team.ReadBasic.All', 'Channel.ReadBasic.All', 'ChannelMessage.Read.All']),
  sharepoint: microsoft(['Sites.ReadWrite.All', 'Files.ReadWrite.All']),
}

// ── deployment setup ─────────────────────────────────────────────────────────────────────
const isProd = () => process.env.NODE_ENV === 'production'
let devSecret: string | undefined
function stateSecret(): string | null {
  if (process.env.OAUTH_STATE_SECRET) return process.env.OAUTH_STATE_SECRET
  if (isProd()) return null
  devSecret ??= randomBytes(32).toString('hex') // local only: valid until the dev server restarts
  return devSecret
}

/** Which variables a provider still needs on this deployment. Names only, never values. */
export function missingVars(provider: IntegrationProvider): string[] {
  if (provider === 'notetaker') return meetingProvider().missingConfig()
  const info = PROVIDERS.find((p) => p.id === provider)!
  const missing = info.env.filter((v) => !process.env[v])
  if (info.auth === 'oauth' && !stateSecret()) missing.push('OAUTH_STATE_SECRET')
  return missing
}

export function appOrigin(event: H3Event): string {
  return (process.env.PUBLIC_APP_URL ?? getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin).replace(/\/$/, '')
}
export const callbackUrl = (event: H3Event, provider: IntegrationProvider) => `${appOrigin(event)}/api/integrations/${provider}/callback`

// ── state: signed, short-lived, and tied to the browser that started the flow ───────────────
export interface OAuthState { p: IntegrationProvider; o: string; u: string; n: string; e: number }
const NONCE_COOKIE = 'sopee_oauth_nonce'

function sign(body: string) {
  return createHmac('sha256', stateSecret()!).update(body).digest('base64url')
}
export function issueState(event: H3Event, s: Omit<OAuthState, 'n' | 'e'>): string {
  const n = randomBytes(16).toString('base64url')
  const body = Buffer.from(JSON.stringify({ ...s, n, e: Date.now() + 10 * 60_000 })).toString('base64url')
  setCookie(event, NONCE_COOKIE, n, { httpOnly: true, sameSite: 'lax', secure: isProd(), path: '/api/integrations', maxAge: 600 })
  return `${body}.${sign(body)}`
}
export function readState(event: H3Event, raw: unknown): OAuthState {
  const fail = () => { throw createError({ statusCode: 400, statusMessage: 'This connection attempt expired or didn’t start here. Try connecting again.' }) }
  if (typeof raw !== 'string' || !stateSecret()) return fail()
  const [body, mac] = raw.split('.')
  if (!body || !mac) return fail()
  const want = Buffer.from(sign(body))
  const got = Buffer.from(mac)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return fail()
  const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OAuthState
  const cookie = getCookie(event, NONCE_COOKIE)
  deleteCookie(event, NONCE_COOKIE, { path: '/api/integrations' })
  if (s.e < Date.now() || !cookie || cookie !== s.n) return fail()
  return s
}

// ── the two legs ─────────────────────────────────────────────────────────────────────────
export function authorizeUrl(event: H3Event, provider: IntegrationProvider, state: string): string {
  const p = OAUTH[provider]!
  const u = new URL(p.authorize)
  u.searchParams.set('client_id', process.env[p.clientIdVar]!)
  u.searchParams.set('redirect_uri', callbackUrl(event, provider))
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('state', state)
  if (p.scopes.length) u.searchParams.set('scope', p.scopes.join(p.scopeSeparator ?? ' '))
  for (const [k, v] of Object.entries(p.authorizeParams ?? {})) u.searchParams.set(k, v)
  return u.toString()
}

async function tokenRequest(p: OAuthProvider, params: Record<string, string>): Promise<Tokens> {
  const id = process.env[p.clientIdVar]!
  const secret = process.env[p.clientSecretVar]!
  const headers: Record<string, string> = { accept: 'application/json' }
  const fields: Record<string, string> = { ...params }
  if (p.tokenAuth === 'basic') headers.authorization = `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`
  else Object.assign(fields, { client_id: id, client_secret: secret })
  let body: string
  if (p.tokenFormat === 'json') { headers['content-type'] = 'application/json'; body = JSON.stringify(fields) }
  else { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(fields).toString() }
  const r = await fetch(p.token, { method: 'POST', headers, body })
  const raw = await r.json().catch(() => ({})) as Record<string, any>
  // Slack answers 200 with ok:false on failure
  if (!r.ok || raw.ok === false || !raw.access_token) throw new Error(`token exchange failed: ${raw.error ?? raw.error_description ?? r.status}`)
  return { access_token: raw.access_token, refresh_token: raw.refresh_token, expires_in: raw.expires_in, scope: raw.scope, raw }
}

export function exchangeCode(event: H3Event, provider: IntegrationProvider, code: string) {
  return tokenRequest(OAUTH[provider]!, { grant_type: 'authorization_code', code, redirect_uri: callbackUrl(event, provider) })
}
export function refreshTokens(provider: IntegrationProvider, refreshToken: string) {
  return tokenRequest(OAUTH[provider]!, { grant_type: 'refresh_token', refresh_token: refreshToken })
}
