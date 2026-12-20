import { z } from 'zod'
import { isDocumentSource, providerById } from '#shared/integrations'
import { DOC_SOURCES } from '../../../doc-sources'

const Body = z.object({ orgId: z.string().uuid(), query: z.string().max(200).default('') })

/** The documents the workspace's connected account can open, newest first, for someone importing one */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  if (!isDocumentSource(provider)) throw createError({ statusCode: 404, statusMessage: 'Nothing can be imported from there' })
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  await member(event, parsed.data.orgId, 'editor')
  const { integrationId, token } = await accessToken(parsed.data.orgId, provider)
  try {
    return { documents: await DOC_SOURCES[provider].list(token, parsed.data.query) }
  } catch (e) {
    throw await sourceProblem(e, integrationId, providerById(provider)!.name)
  }
})
