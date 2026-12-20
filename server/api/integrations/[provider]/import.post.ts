import { z } from 'zod'
import { isDocumentSource, providerById } from '#shared/integrations'
import { DOC_SOURCES } from '../../../doc-sources'

const Body = z.object({ orgId: z.string().uuid(), id: z.string().min(1).max(200) })

/**
 * One document from a connected app, as Markdown. Nothing is kept here: the library page imports
 * it like a file, as a draft that goes through approval.
 */
export default defineEventHandler(async (event) => {
  const provider = providerParam(event)
  if (!isDocumentSource(provider)) throw createError({ statusCode: 404, statusMessage: 'Nothing can be imported from there' })
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  await member(event, parsed.data.orgId, 'editor')
  const { integrationId, token } = await accessToken(parsed.data.orgId, provider)
  try {
    const doc = await DOC_SOURCES[provider].read(token, parsed.data.id)
    await admin().from('integration').update({ last_synced_at: new Date().toISOString() }).eq('id', integrationId)
    if (!doc.markdown.trim()) throw createError({ statusCode: 422, statusMessage: 'That document has no text to import' })
    return doc
  } catch (e) {
    throw await sourceProblem(e, integrationId, providerById(provider)!.name)
  }
})
