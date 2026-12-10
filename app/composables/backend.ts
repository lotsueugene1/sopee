import type { createClient } from '@aws-amplifygen3/backend-client-js'
import type { Database } from '#shared/types/db'

/*
 * One Amplify Gen 3 client per page, created on first use. Browser only:
 * call it from onMounted or an event handler, never while rendering on the
 * server, where there is no browser session. The SDK is imported on demand
 * so it stays out of the entry chunk every page downloads before hydrating.
 */
type Client = ReturnType<typeof createClient<Database>>
let client: Promise<Client> | undefined

export function backend(): Promise<Client> {
  if (import.meta.server) throw new Error('backend() is browser-only; call it from onMounted or an event handler')
  if (!client) {
    const { amplifyBackendUrl: url, amplifyBackendPublishableKey: key } = useRuntimeConfig().public
    client = import('@aws-amplifygen3/backend-client-js')
      .then(({ createClient }) => createClient<Database>(url, key))
      .catch((e) => {
        client = undefined // let the next call retry, e.g. after a dropped connection
        throw e
      })
  }
  return client
}
