import { htmlToMarkdown } from '#shared/utils/html-to-markdown'
import { pdfLinesToMarkdown, type PdfLine } from '#shared/utils/pdf-text'

/*
 * Reads a file someone imports into the Library and turns it into Markdown, in the browser:
 * the file itself never leaves their computer, only the text they choose to keep.
 */

export type ImportKind = 'markdown' | 'text' | 'docx' | 'pdf'
export interface Imported { kind: ImportKind; markdown: string; title: string | null; warnings: string[] }

export const IMPORT_ACCEPT = '.md,.markdown,.txt,.docx,.pdf,text/markdown,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024
const MAX_PDF_PAGES = 200

export function importKind(file: File): ImportKind | null {
  const ext = file.name.toLowerCase().split('.').pop()
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (ext === 'txt') return 'text'
  if (ext === 'docx') return 'docx'
  if (ext === 'pdf') return 'pdf'
  if (ext === 'doc') throw new Error('Old .doc files can’t be read. Open it in Word and save it as .docx, then import that.')
  return null
}

export async function importFile(file: File): Promise<Imported> {
  const kind = importKind(file)
  if (!kind) throw new Error('Choose a Word (.docx), PDF, Markdown or text file.')
  if (file.size > MAX_IMPORT_BYTES) throw new Error('That file is over 20 MB.')
  if (kind === 'markdown' || kind === 'text') return { kind, ...fromMarkdown(await file.text()), warnings: [] }
  if (kind === 'docx') return fromDocx(file)
  return fromPdf(file)
}

/** A leading "# Title" is the document's title, not a section. */
export function fromMarkdown(source: string): { markdown: string; title: string | null } {
  const text = source.replace(/\r\n?/g, '\n').replace(/^﻿/, '')
  const m = /^\s*#\s+(.+?)\s*#*\s*\n/.exec(text)
  if (m && !/\n#\s+/.test(text.slice(m[0].length))) return { title: m[1]!.trim(), markdown: text.slice(m[0].length).replace(/^\n+/, '') }
  return { title: null, markdown: text }
}

async function fromDocx(file: File): Promise<Imported> {
  const mammoth = (await import('mammoth/mammoth.browser.js')).default
  const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
    styleMap: ['p[style-name=\'Title\'] => h1:fresh', 'p[style-name=\'Subtitle\'] => p:fresh', 'r[style-name=\'Strong\'] => strong'],
    // Images become nothing: Sopee keeps text (the converter counts what was left out)
    convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
  }).catch(() => {
    throw new Error('That Word file couldn’t be read. It may be damaged or password protected.')
  })
  const converted = htmlToMarkdown(result.value)
  if (!converted.markdown.trim()) throw new Error('That Word file has no text to import.')
  const unknownStyles = new Set(result.messages.filter((m) => m.type === 'warning' && /unrecognised (paragraph|run) style/i.test(m.message)).map((m) => /'([^']+)'/.exec(m.message)?.[1]).filter(Boolean))
  const warnings = [...converted.warnings]
  if (unknownStyles.size) warnings.push(`Text in custom Word styles (${[...unknownStyles].slice(0, 3).join(', ')}${unknownStyles.size > 3 ? '…' : ''}) came in as plain paragraphs. Check its headings.`)
  return { kind: 'docx', markdown: converted.markdown, title: converted.title, warnings }
}

async function fromPdf(file: File): Promise<Imported> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const pdf = await task.promise.catch((e: { name?: string }) => {
    throw new Error(e?.name === 'PasswordException' ? 'That PDF is password protected. Remove the password and try again.' : 'That PDF couldn’t be read. It may be damaged.')
  })
  const lines: PdfLine[] = []
  const pages = Math.min(pdf.numPages, MAX_PDF_PAGES)
  for (let p = 1; p <= pages; p++) {
    const page = await pdf.getPage(p)
    const height = page.getViewport({ scale: 1 }).height
    // Loading the operator list resolves real font names, which tell bold text apart
    await page.getOperatorList()
    const content = await page.getTextContent()
    const boldFont = new Map<string, boolean>()
    const isBold = (fontName: string) => {
      if (!boldFont.has(fontName)) {
        let name = ''
        try { name = (page.commonObjs.get(fontName) as { name?: string } | undefined)?.name ?? '' } catch { /* not loaded */ }
        boldFont.set(fontName, /bold|black|heavy|semibold|demi/i.test(name))
      }
      return boldFont.get(fontName)!
    }
    let current: (PdfLine & { y: number; allBold: boolean; endX: number }) | null = null
    for (const item of content.items) {
      if (!('str' in item)) continue
      const size = Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0) || Math.abs(item.transform[0] ?? 0)
      const x = item.transform[4] ?? 0
      const y = item.transform[5] ?? 0
      if (item.str.trim()) {
        if (current && Math.abs(current.y - y) <= Math.max(size, current.size) * 0.5) {
          // Runs on one line often come without the space between them: a visible gap is one
          const spaced = current.text.endsWith(' ') || item.str.startsWith(' ') || x - current.endX < size * 0.15
          current.text += (spaced ? '' : ' ') + item.str
          current.size = Math.max(current.size, size)
          current.allBold &&= isBold(item.fontName)
          current.endX = x + item.width
        } else {
          if (current) lines.push(finish(current))
          current = { page: p, text: item.str, size, top: height - y, y, bold: false, allBold: isBold(item.fontName), endX: x + item.width }
        }
      }
      if (item.hasEOL && current) {
        lines.push(finish(current))
        current = null
      }
    }
    if (current) lines.push(finish(current))
    page.cleanup()
  }
  const total = pdf.numPages
  await task.destroy()
  if (!lines.some((l) => l.text.trim())) throw new Error('This PDF has no text layer (it may be a scan). Export it from the original as Word or text, then import that.')
  const { markdown, title } = pdfLinesToMarkdown(lines)
  const warnings = ['PDFs keep only their text. Check the headings, lists and any tables before sending it for approval.']
  if (total > MAX_PDF_PAGES) warnings.push(`Only the first ${MAX_PDF_PAGES} of ${total} pages were imported.`)
  return { kind: 'pdf', markdown, title, warnings }
}

function finish(l: PdfLine & { allBold: boolean }): PdfLine {
  return { page: l.page, text: l.text, size: l.size, top: l.top, bold: l.allBold }
}

export const TRANSCRIPT_ACCEPT = '.vtt,.srt,.txt,.docx,text/vtt,text/plain,application/x-subrip,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** A transcript saved from a meeting app, as text: caption and text files as they are, a Word file's paragraphs */
export async function transcriptText(file: File): Promise<string> {
  if (file.size > 10 * 1024 * 1024) throw new Error('That file is larger than 10 MB.')
  if (/\.docx$/i.test(file.name)) {
    const mammoth = (await import('mammoth/mammoth.browser.js')).default
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() }).catch(() => {
      throw new Error('That Word file couldn’t be read. It may be damaged or password protected.')
    })
    return result.value
  }
  if (/\.(vtt|srt|txt)$/i.test(file.name) || file.type.startsWith('text/')) return file.text()
  throw new Error('Choose a caption file (.vtt or .srt), a text file or a Word file.')
}
