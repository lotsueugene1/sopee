import type { IntegrationProvider } from '#shared/integrations'

/*
 * Where each connected app answers. While developing without an app's client ID, Sopee talks to
 * the stand-in the dev server serves under /_standin (server/standin), so connecting and importing
 * run locally. `import.meta.dev` is false in every build: a deployed Sopee only reaches the apps.
 */
const REAL = {
  google: { accounts: 'https://accounts.google.com', oauth: 'https://oauth2.googleapis.com', drive: 'https://www.googleapis.com' },
  notion: { api: 'https://api.notion.com' },
} as const

export type AppGroup = keyof typeof REAL
const GROUP: Partial<Record<IntegrationProvider, AppGroup>> = { google_docs: 'google', notion: 'notion' }
export const groupOf = (p: IntegrationProvider): AppGroup | null => GROUP[p] ?? null

const ID_VAR: Record<AppGroup, string> = { google: 'GOOGLE_CLIENT_ID', notion: 'NOTION_CLIENT_ID' }
const SECRET_VAR: Record<AppGroup, string> = { google: 'GOOGLE_CLIENT_SECRET', notion: 'NOTION_CLIENT_SECRET' }

/** Stand-in client IDs, codes and tokens start with this, so none can pass for a real one */
export const STANDIN_PREFIX = 'test_'

export function onStandIn(group: AppGroup): boolean {
  return !!import.meta.dev && !process.env[ID_VAR[group]]
}

function standInOrigin(): string {
  return (process.env.PUBLIC_APP_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, '')
}

export function appHost<G extends AppGroup>(group: G, key: keyof (typeof REAL)[G]): string {
  return onStandIn(group) ? `${standInOrigin()}/_standin/${group}/${String(key)}` : (REAL[group][key] as string)
}

export function appClient(group: AppGroup): { id: string | undefined; secret: string | undefined } {
  if (onStandIn(group)) return { id: `${STANDIN_PREFIX}${group}_client`, secret: `${STANDIN_PREFIX}${group}_secret` }
  return { id: process.env[ID_VAR[group]], secret: process.env[SECRET_VAR[group]] }
}

/** The variables a group still needs here; on its stand-in, none */
export const clientVarsMissing = (group: AppGroup): string[] => (onStandIn(group) ? [] : [ID_VAR[group], SECRET_VAR[group]].filter((v) => !process.env[v]))
