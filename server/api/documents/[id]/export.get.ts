import { controlledCopy } from '../../../services/documents/export/controlled-copy'
import { toDocx } from '../../../services/documents/export/docx'
import { toMarkdown } from '../../../services/documents/export/markdown'
import { toPdf } from '../../../services/documents/export/pdf'

const TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  md: 'text/markdown; charset=utf-8',
} as const

/**
 * Downloads a controlled copy of a version (default: the latest) as PDF, Word or Markdown. Anyone
 * who can see the document can export it; each export is recorded in the audit log.
 */
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const format = String(q.format ?? 'pdf') as keyof typeof TYPES
  if (!(format in TYPES)) throw createError({ statusCode: 400, statusMessage: 'Choose PDF, Word or Markdown' })
  const version = q.version ? Number(q.version) : null
  if (version !== null && (!Number.isInteger(version) || version < 1)) throw createError({ statusCode: 400, statusMessage: 'That version doesn’t exist' })

  const { who, doc, orgId } = await documentFor(event, 'member')
  const copy = await controlledCopy(admin(), { documentId: doc.id, version, printedBy: signerName(who), origin: getRequestURL(event).origin })
  const body = format === 'pdf' ? Buffer.from(await toPdf(copy)) : format === 'docx' ? await toDocx(copy) : toMarkdown(copy)

  await auditAs(who, orgId, 'document.exported', { type: 'document', id: doc.id, label: `${doc.number} ${doc.title}` }, { format, version: copy.versionLabel })
  const name = `${copy.number} ${copy.title} (${copy.versionLabel})`.replace(/[^\w .()-]+/g, '').replace(/\s+/g, ' ').trim()
  setResponseHeaders(event, {
    'content-type': TYPES[format],
    'content-disposition': `attachment; filename="${name}.${format}"; filename*=UTF-8''${encodeURIComponent(`${name}.${format}`)}`,
    'cache-control': 'private, no-store',
  })
  return body
})
