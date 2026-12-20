import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { PROVIDERS, type IntegrationProvider } from '#shared/integrations'
import { appClient, appHost, clientVarsMissing, groupOf, type AppGroup } from './app-hosts'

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
  /** Its client and hosts come from app-hosts.ts, so it runs on the stand-in while developing */
  group?: AppGroup
  account: (t: Tokens) => Promise<Account>
  revoke?: (accessToken: string) => Promise<void>
}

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
  google_docs: {
    get authorize() { return `${appHost('google', 'accounts')}/o/oauth2/v2/auth` },
    get token() { return `${appHost('google', 'oauth')}/token` },
    // Reading Docs to import them; Drive's own read scope is what lists them and exports one as Markdown
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
    authorizeParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
    tokenAuth: 'body', tokenFormat: 'form', clientIdVar: 'GOOGLE_CLIENT_ID', clientSecretVar: 'GOOGLE_CLIENT_SECRET', group: 'google',
    account: async (t) => {
      const r = await fetch(`${appHost('google', 'drive')}/drive/v3/about?fields=user(emailAddress,displayName)`, { headers: { authorization: `Bearer ${t.access_token}` } })
      const about = await r.json().catch(() => ({})) as { user?: { emailAddress?: string; displayName?: string } }
      return { label: about.user?.emailAddress ?? about.user?.displayName ?? 'Google account', externalId: about.user?.emailAddress ?? null }
    },
    revoke: async (token) => { await fetch(`${appHost('google', 'oauth')}/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }) },
  },
  notion: {
    get authorize() { return `${appHost('notion', 'api')}/v1/oauth/authorize` },
    get token() { return `${appHost('notion', 'api')}/v1/oauth/token` },
    scopes: [],
    authorizeParams: { owner: 'user' },
    tokenAuth: 'basic', tokenFormat: 'json', clientIdVar: 'NOTION_CLIENT_ID', clientSecretVar: 'NOTION_CLIENT_SECRET', group: 'notion',
    account: async (t) => ({ label: t.raw.workspace_name ?? 'Notion workspace', externalId: t.raw.workspace_id ?? null }),
  },
}

const clientOf = (p: OAuthProvider) => (p.group ? appClient(p.group) : { id: process.env[p.clientIdVar], secret: process.env[p.clientSecretVar] })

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
  const group = groupOf(provider)
  const missing = group ? clientVarsMissing(group) : info.env.filter((v) => !process.env[v])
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
  u.searchParams.set('client_id', clientOf(p).id!)
  u.searchParams.set('redirect_uri', callbackUrl(event, provider))
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('state', state)
  if (p.scopes.length) u.searchParams.set('scope', p.scopes.join(p.scopeSeparator ?? ' '))
  for (const [k, v] of Object.entries(p.authorizeParams ?? {})) u.searchParams.set(k, v)
  return u.toString()
}

async function tokenRequest(p: OAuthProvider, params: Record<string, string>): Promise<Tokens> {
  const { id, secret } = clientOf(p) as { id: string; secret: string }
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
