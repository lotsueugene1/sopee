import type { DocumentSource } from '#shared/integrations'
import { googleDocs } from './google-docs'
import { notion } from './notion'
import type { DocSource } from './fetch'

export { SourceError, type DocSource, type Imported } from './fetch'

/*
 * Where documents are imported from. Each source lists what the connected account can open and
 * hands back one document as Markdown; the library page then imports it like a file.
 */

export const DOC_SOURCES: Record<DocumentSource, DocSource> = { google_docs: googleDocs, notion }
