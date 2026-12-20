// The backend the scripts work on, as service_role (bypasses RLS): server-side tooling only. Local by
// default; a deployed one needs --allow-remote, AMPLIFY_BACKEND_URL, AWS_REGION and your own AWS credentials.
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const root = new URL('../', import.meta.url)
export const url: string = process.env.AMPLIFY_BACKEND_URL ?? JSON.parse(readFileSync(new URL('amplify.local.json', root), 'utf8')).local.endpoint
export const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)/.test(url)
if (!LOCAL && !process.argv.includes('--allow-remote')) {
  throw new Error(`Refusing to change a non-local backend (${url}) without --allow-remote`)
}
if (!LOCAL && !process.env.AWS_REGION && !process.env.AWS_DEFAULT_REGION) {
  throw new Error('Set AWS_REGION to the deployed backend\'s region: requests to it are signed for that region')
}

// The local stack only checks that a request is signed; a deployed backend takes real AWS credentials
const credentials = LOCAL ? async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) : fromNodeProviderChain()
export const admin = createServerAdmin({ baseUrl: `${url}/auth`, ...(LOCAL ? {} : { awsCredentialsProvider: credentials }) })
export const db = createClient(url, { awsCredentialsProvider: credentials })

export function must<T>(res: { data: T | null; error: unknown }, what: string): T {
  if (res.error) throw new Error(`${what}: ${JSON.stringify(res.error)}`)
  return res.data as T
}

export async function findUser(email: string): Promise<{ id: string; email: string; name: string } | null> {
  const found = await admin.listUsers({ search: { field: 'email', value: email } })
  if (found.error) throw new Error(`listUsers ${email}: ${JSON.stringify(found.error)}`)
  const user = (found.data as any)?.users?.find((u: any) => u.email?.toLowerCase() === email.toLowerCase())
  return user ? { id: user.id, email: user.email, name: user.name ?? '' } : null
}

/**
 * Made, with its email already verified, if there is none. A `password` is set either way; without one
 * an existing account keeps its own.
 */
export async function ensureUser(email: string, name: string, password?: string): Promise<string> {
  const existing = await findUser(email)
  if (existing) {
    if (password) must(await admin.setUserPassword({ userId: existing.id, newPassword: password }), `set the password of ${email}`)
    return existing.id
  }
  const created = await admin.createUser({ email, password: password ?? randomBytes(18).toString('base64url'), name, data: { emailVerified: true } } as any)
  if (created.error) throw new Error(`createUser ${email}: ${JSON.stringify(created.error)}`)
  return ((created.data as any).user ?? created.data).id
}
