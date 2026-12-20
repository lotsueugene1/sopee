import { readFileSync } from 'node:fs'

/** What the local stack recorded: it reuses a project's last port, so the app isn't always on 3000 */
function localStack(): { frontend_port?: number; mail_url?: string } {
  try {
    return JSON.parse(readFileSync(new URL('../../amplify.local.json', import.meta.url), 'utf8')).local ?? {}
  } catch {
    return {} // no local stack has run yet: fall back to the usual ports
  }
}
function localApp(): string {
  const port = localStack().frontend_port
  return port ? `http://localhost:${port}` : 'http://localhost:3000'
}

/** Mailpit, which catches the local stack's email */
export const MAIL_URL = localStack().mail_url ?? 'http://localhost:8025'

export const BASE_URL = process.env.BASE_URL || localApp()

/** A local app has a local backend, which the tests may seed and change */
export const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(BASE_URL)

export function localSetting(name: string): string {
  try {
    return readFileSync('.env', 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2') ?? ''
  } catch {
    return ''
  }
}

/** One workspace per browser project, rebuilt from the seed each local run, so data changes never leak between them */
export const WORKSPACES = { desktop: 'E2E Checks (desktop)', mobile: 'E2E Checks (mobile)' } as const
export type Project = keyof typeof WORKSPACES

/** A seed copy (local only) for members.spec.ts, with the member as an approver */
export const MEMBERS_WORKSPACE = 'E2E Members'

/** Made by the setup: the owner of every test workspace, and an approver in the members one */
export const ACCOUNTS = { owner: 'e2e@example.com', member: 'e2e-member@example.com' } as const

/** Saved sessions, written by auth.setup.ts */
export const stateFile = (name: Project | 'member') => `playwright/.auth/${name}.json`

/** Cleanup for desktop-only specs: the phone project skips their tests but still runs hooks, which would delete rows the desktop run uses */
export const desktopOnly = (clean: () => Promise<void>) => async ({}, { project }: { project: { use: { isMobile?: boolean } } }) => {
  if (!project.use.isMobile) await clean()
}
