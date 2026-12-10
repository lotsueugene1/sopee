import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'

const Body = z.object({ repair: z.boolean().optional() }).optional()

/*
 * The demo entrance: anyone can use Sopee as the demo account without signing in. The account and
 * its workspace are shared by everyone who visits, so this answers with the account's sign-in and
 * the workspace to open, after making sure both still work: a visitor may have left the workspace
 * or changed the account's password, and the next visitor should still get in.
 *
 * Off when NUXT_PUBLIC_DEMO is false. The sign-in comes from NUXT_DEMO_EMAIL and NUXT_DEMO_PASSWORD
 * (a secret); in local development, from .secrets/demo-login.txt, which the seed script writes.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  if (!config.public.demo) throw createError({ statusCode: 404, statusMessage: 'The demo is turned off' })
  const parsed = Body.safeParse(await readBody(event).catch(() => undefined))
  const repair = parsed.success && parsed.data?.repair === true

  const login = demoLogin(config.demoEmail, config.demoPassword)
  if (!login) throw createError({ statusCode: 503, statusMessage: 'The demo isn’t set up yet' })

  const users = await authAdmin().listUsers({ search: { field: 'email', value: login.email } })
  const user = (users.data as { users?: { id: string; email: string }[] } | null)?.users?.find((u) => u.email.toLowerCase() === login.email.toLowerCase())
  if (!user) {
    console.warn('[demo] the demo account is missing', users.error?.code)
    throw createError({ statusCode: 503, statusMessage: 'The demo isn’t set up yet' })
  }

  // The client asks for a repair after the sign-in it was given didn't work
  if (repair) {
    await authAdmin().unbanUser({ userId: user.id }).catch(() => {})
    const { error } = await authAdmin().setUserPassword({ userId: user.id, newPassword: login.password })
    if (error) console.warn('[demo] password reset failed', error.code, error.message)
  }

  // Keep the account an owner of the demo workspace, so it always opens there
  const db = admin()
  const { data: orgs } = await db.from('organization').select('id, created_at').eq('name', config.demoOrg).order('created_at', { ascending: true }).limit(1)
  const orgId = orgs?.[0]?.id ?? null
  if (orgId) {
    const { data: membership } = await db.from('org_member').select('role').eq('org_id', orgId).eq('user_id', user.id).maybeSingle()
    if (!membership) {
      const { data: me } = await authAdmin().getUser({ id: user.id })
      const name = (me as { name?: string; user?: { name?: string } } | null)?.user?.name ?? (me as { name?: string } | null)?.name ?? login.email.split('@')[0]!
      const { error } = await db.from('org_member').insert({ org_id: orgId, user_id: user.id, role: 'owner', display_name: name, email: login.email })
      if (error) console.warn('[demo] could not restore the membership', error.code, error.message)
    } else if (membership.role !== 'owner') {
      await db.from('org_member').update({ role: 'owner' }).eq('org_id', orgId).eq('user_id', user.id)
    }
  } else {
    console.warn('[demo] no workspace named', config.demoOrg)
  }

  return { email: login.email, password: login.password, orgId }
})

function demoLogin(email: string, password: string): { email: string; password: string } | null {
  if (email && password) return { email, password }
  if (!import.meta.dev) return null
  const file = resolve(process.cwd(), '.secrets/demo-login.txt')
  if (!existsSync(file)) return null
  const text = readFileSync(file, 'utf8')
  const fromFile = { email: email || /email:\s*(\S+)/.exec(text)?.[1] || '', password: /password:\s*(\S+)/.exec(text)?.[1] || '' }
  return fromFile.email && fromFile.password ? fromFile : null
}
