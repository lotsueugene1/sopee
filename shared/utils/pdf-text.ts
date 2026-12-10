/*
 * Turns the text lines of a PDF into Markdown. PDFs keep where text sits, not what it is, so
 * headings are guessed from size and weight, lists from their bullets, and paragraphs from the
 * space between lines. Running headers, footers and page numbers are dropped.
 */

export interface PdfLine {
  page: number
  text: string
  /** Font size in points (the largest on the line) */
  size: number
  /** Distance from the top of the page, in points */
  top: number
  /** Whether the whole line is in a bold font */
  bold: boolean
}

const BULLET = /^[•●▪◦‣∙·○■□➢➤►\-–—*]\s+/
const NUMBERED_ITEM = /^(\d{1,2}|[a-z])[.)]\s+/i
const NUMBERED_HEADING = /^\d+(\.\d+)*\.?\s+\S/
const PAGE_NUMBER = /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i

export function pdfLinesToMarkdown(input: PdfLine[]): { markdown: string; title: string | null } {
  const pages = new Set(input.map((l) => l.page)).size
  // Running headers and footers sit at the top or bottom of most pages. Only the first and last
  // two lines of a page are candidates; a line that differs only by its numbers ("Page 3 of 9")
  // counts as the same line when it's the very first or last.
  const byPage = new Map<number, PdfLine[]>()
  for (const l of input) byPage.set(l.page, [...(byPage.get(l.page) ?? []), l])
  const edge = new Map<PdfLine, 'outer' | 'inner'>()
  for (const list of byPage.values()) {
    const sorted = [...list].sort((a, b) => a.top - b.top)
    sorted.forEach((l, i) => {
      if (i === 0 || i === sorted.length - 1) edge.set(l, 'outer')
      else if (i === 1 || i === sorted.length - 2) edge.set(l, 'inner')
    })
  }
  const exact = (l: PdfLine) => l.text.trim()
  const loose = (l: PdfLine) => l.text.trim().replace(/\d+/g, '#')
  const count = (key: (l: PdfLine) => string, where: (l: PdfLine) => boolean) => {
    const seen = new Map<string, Set<number>>()
    for (const l of input) if (where(l)) seen.set(key(l), (seen.get(key(l)) ?? new Set()).add(l.page))
    return seen
  }
  const exactSeen = count(exact, (l) => edge.has(l))
  const looseSeen = count(loose, (l) => edge.get(l) === 'outer')
  const most = Math.ceil(pages * 0.6)
  const repeated = (l: PdfLine) => pages >= 3 && (
    (edge.has(l) && (exactSeen.get(exact(l))?.size ?? 0) >= most)
    || (edge.get(l) === 'outer' && (looseSeen.get(loose(l))?.size ?? 0) >= most))
  const lines = input.filter((l) => l.text.trim() && !PAGE_NUMBER.test(l.text.trim()) && !repeated(l))
  if (!lines.length) return { markdown: '', title: null }

  // The body size is the one most of the text is set in
  const weight = new Map<number, number>()
  for (const l of lines) weight.set(Math.round(l.size), (weight.get(Math.round(l.size)) ?? 0) + l.text.length)
  const body = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]![0]

  const kind = (l: PdfLine): 'h2' | 'h3' | 'bullet' | 'item' | 'text' => {
    const t = l.text.trim()
    const short = t.length <= 120 && !/[.:;,]$/.test(t)
    if (short && l.size >= body * 1.45) return 'h2'
    if (short && l.size >= body * 1.15) return 'h3'
    // Bold lines set in the body size: headings when short, or numbered like "3.2 Refunds"
    if (short && l.bold && (t.length <= 80 || NUMBERED_HEADING.test(t))) return 'h3'
    if (BULLET.test(t)) return 'bullet'
    if (NUMBERED_ITEM.test(t)) return 'item'
    return 'text'
  }

  // A title: the largest line at the top of the first page, bigger than any heading after it
  let title: string | null = null
  const first = lines[0]!
  if (first.page === Math.min(...lines.map((l) => l.page)) && first.size >= body * 1.45 && first.size >= Math.max(...lines.slice(1).map((l) => l.size))) {
    title = first.text.trim()
    lines.shift()
  }
  // Two heading sizes at most: the largest heading size in the document is ##
  const headingSizes = lines.filter((l) => kind(l) === 'h2' || kind(l) === 'h3').map((l) => Math.round(l.size))
  const biggest = headingSizes.length ? Math.max(...headingSizes) : 0
  const sectionsAreH3 = !lines.some((l) => kind(l) === 'h2')

  const out: string[] = []
  let para = ''
  let prev: PdfLine | null = null
  const flush = () => {
    if (para.trim()) out.push(escape(para.trim()))
    para = ''
  }
  for (const l of lines) {
    const t = l.text.trim().replace(/\s+/g, ' ')
    const k = kind(l)
    const gap = prev && prev.page === l.page ? l.top - prev.top : Infinity
    const lineHeight = Math.max(l.size, prev?.size ?? 0) * 1.25
    if (k === 'h2' || k === 'h3') {
      flush()
      const level = sectionsAreH3 || Math.round(l.size) >= biggest ? 2 : 3
      // A heading split over two lines: join it to the one just written
      const lastOut = out[out.length - 1]
      if (prev && (kind(prev) === 'h2' || kind(prev) === 'h3') && lastOut?.startsWith('#') && gap <= lineHeight * 1.1 && Math.round(prev.size) === Math.round(l.size)) out[out.length - 1] = `${lastOut} ${t}`
      else out.push(`${'#'.repeat(level)} ${t}`)
    } else if (k === 'bullet') {
      flush()
      out.push(`- ${escape(t.replace(BULLET, ''))}`)
    } else if (k === 'item') {
      flush()
      const n = /^(\d{1,2})/.exec(t)?.[1]
      out.push(n ? `${n}. ${escape(t.replace(NUMBERED_ITEM, ''))}` : `- ${escape(t)}`)
    } else if (prev && (kind(prev) === 'bullet' || kind(prev) === 'item') && !para && gap <= lineHeight * 1.2) {
      // The wrapped second line of a list item
      out[out.length - 1] = joinLine(out[out.length - 1]!, escape(t))
    } else {
      if (para && gap > lineHeight * 1.5) flush()
      para = para ? joinLine(para, t) : t
    }
    prev = l
  }
  flush()
  // Consecutive list items belong to one list: no blank line between them
  const md = out.reduce((acc, block, i) => {
    const prevBlock = out[i - 1]
    const isItem = (b?: string) => !!b && /^(- |\d+\. )/.test(b)
    return acc + (i === 0 ? '' : isItem(block) && isItem(prevBlock) ? '\n' : '\n\n') + block
  }, '')
  return { markdown: md ? `${md}\n` : '', title }
}

/** Joins a wrapped line, mending words hyphenated across the break. */
function joinLine(a: string, b: string): string {
  return /[a-z]-$/.test(a) && /^[a-z]/.test(b) ? `${a.slice(0, -1)}${b}` : `${a} ${b}`
}

function escape(s: string): string {
  return s.replace(/[\\`*_[\]<]/g, (c) => `\\${c}`).replace(/^(#{1,6}\s|>)/, '\\$1')
}
