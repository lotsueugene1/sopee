import type { SourceDocument } from '#shared/integrations'
import { levelHeadings } from '#shared/utils/level-headings'
import { appHost } from '../utils/app-hosts'
import { SourceError, sourceFetch, type DocSource } from './fetch'

const DOC_TYPE = 'application/vnd.google-apps.document'
/** Drive exports at most 10 MB of a file */
const MAX_EXPORT = 10 * 1024 * 1024

const drive = (path: string) => `${appHost('google', 'drive')}/drive/v3${path}`
const quoted = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

/**
 * Drive's Markdown export, ready to import: pictures come out as data URLs at the end, which Sopee
 * doesn't keep, so they go, and a note says how many.
 */
export function cleanExport(markdown: string): { markdown: string; images: number } {
  let images = 0
  const out = markdown
    .replace(/^\[image\d+\]:\s*<data:[^>]*>\s*$/gm, () => '')
    .replace(/!\[[^\]]*\]\[image\d+\]/g, () => (images++, ''))
    .replace(/!\[[^\]]*\]\(data:[^)]*\)/g, () => (images++, ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { markdown: out, images }
}

export const googleDocs: DocSource = {
  async list(token, query) {
    const q = [`mimeType=${quoted(DOC_TYPE)}`, 'trashed=false', ...(query.trim() ? [`name contains ${quoted(query.trim())}`] : [])].join(' and ')
    const params = new URLSearchParams({
      q, orderBy: 'modifiedTime desc', pageSize: '25', fields: 'files(id,name,modifiedTime,webViewLink)',
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
    })
    const r = await sourceFetch(drive(`/files?${params}`), { token })
    const body = await r.json() as { files?: { id: string; name: string; modifiedTime?: string; webViewLink?: string }[] }
    return (body.files ?? []).map((f): SourceDocument => ({ id: f.id, title: f.name || 'Untitled document', editedAt: f.modifiedTime ?? null, url: f.webViewLink ?? null }))
  },

  async read(token, id) {
    if (!/^[\w-]{10,200}$/.test(id)) throw new SourceError('not_found', 'not a Drive file id')
    const meta = await (await sourceFetch(drive(`/files/${id}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`), { token })).json() as { name?: string; mimeType?: string; webViewLink?: string }
    if (meta.mimeType !== DOC_TYPE) throw new SourceError('not_found', 'not a Google Doc')
    const r = await sourceFetch(drive(`/files/${id}/export?mimeType=text%2Fmarkdown`), { token, headers: { accept: 'text/markdown' } })
    if (Number(r.headers.get('content-length') ?? 0) > MAX_EXPORT) throw new SourceError('too_large', 'export too large')
    const cleaned = cleanExport(await r.text())
    const { markdown } = levelHeadings(cleaned.markdown)
    const images = cleaned.images
    const warnings = images ? [`${images} ${images === 1 ? 'picture was' : 'pictures were'} left out: Sopee keeps text.`] : []
    return { title: meta.name || 'Untitled document', markdown, url: meta.webViewLink ?? null, warnings }
  },
}
