import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib'
import { parseDocument, type Block, type Run } from './model'
import { UNCONTROLLED, controlRows, type ControlledCopy } from './controlled-copy'

/*
 * A controlled copy as a PDF, laid out here with pdf-lib's built-in fonts (no browser or font
 * files needed on the server). The built-in fonts cover Western European text (WinAnsi); other
 * characters print as their closest plain form or "?".
 */

const PAGE_W = 612
const PAGE_H = 792
const LEFT = 56
const RIGHT = 56
const TOP = 66
const BOTTOM = 62
const WIDTH = PAGE_W - LEFT - RIGHT

const INK = rgb(0.07, 0.08, 0.1)
const MUTED = rgb(0.42, 0.45, 0.5)
const LINK = rgb(0.1, 0.32, 0.78)
const RULE = rgb(0.79, 0.8, 0.82)
const SHADE = rgb(0.95, 0.96, 0.97)

const SUBS: Record<string, string> = {
  '☐': '[ ]', '☑': '[x]', '☒': '[x]', '✓': 'v', '✔': 'v', '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '≠': '!=',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '‑': '-', '−': '-', '\t': '    ', '​': '',
}

interface Piece { text: string; font: PDFFont; color: RGB; strike: boolean; width: number }
interface Line { pieces: Piece[]; width: number }
interface Fonts { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont; mono: PDFFont }

export class Layout {
  page!: PDFPage
  y = 0
  constructor(readonly pdf: PDFDocument, readonly f: Fonts, private readonly charset: Set<number>, private readonly size: [number, number] = [PAGE_W, PAGE_H]) {
    this.newPage()
  }

  newPage() {
    this.page = this.pdf.addPage(this.size)
    this.y = this.size[1] - TOP
  }

  /** Starts a new page unless `height` still fits on this one. */
  need(height: number) {
    if (this.y - height < BOTTOM) this.newPage()
  }

  clean(text: string): string {
    let out = ''
    for (const ch of text) {
      const cp = ch.codePointAt(0)!
      if (this.charset.has(cp)) out += ch
      else if (ch in SUBS) out += SUBS[ch]
      else {
        const plainForm = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '')
        out += [...plainForm].every((c) => this.charset.has(c.codePointAt(0)!)) && plainForm ? plainForm : '?'
      }
    }
    return out
  }

  fontOf(r: Run): PDFFont {
    if (r.code) return this.f.mono
    if (r.bold && r.italic) return this.f.boldItalic
    if (r.bold) return this.f.bold
    if (r.italic) return this.f.italic
    return this.f.regular
  }

  /** Word-wraps runs to `width`. Words longer than a line are split. */
  wrap(runs: Run[], size: number, width: number, color = INK): Line[] {
    const lines: Line[] = [{ pieces: [], width: 0 }]
    const push = (text: string, font: PDFFont, c: RGB, strike: boolean) => {
      const line = lines.at(-1)!
      const w = font.widthOfTextAtSize(text, size)
      line.pieces.push({ text, font, color: c, strike, width: w })
      line.width += w
    }
    for (const r of runs) {
      const font = this.fontOf(r)
      const c = r.link ? LINK : color
      for (const [i, part] of this.clean(r.text).split('\n').entries()) {
        if (i > 0) lines.push({ pieces: [], width: 0 })
        for (const token of part.split(/(\s+)/).filter(Boolean)) {
          const space = /^\s+$/.test(token)
          const line = lines.at(-1)!
          if (space) {
            if (line.pieces.length) push(' ', font, c, !!r.strike)
            continue
          }
          let w = font.widthOfTextAtSize(token, size)
          if (line.width + w > width && line.pieces.length) {
            // drop the trailing space before breaking
            const last = line.pieces.at(-1)!
            if (last.text === ' ') { line.pieces.pop(); line.width -= last.width }
            lines.push({ pieces: [], width: 0 })
          }
          let rest = token
          while (w > width && rest.length > 1) {
            let n = rest.length - 1
            while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > width) n--
            push(rest.slice(0, n), font, c, !!r.strike)
            lines.push({ pieces: [], width: 0 })
            rest = rest.slice(n)
            w = font.widthOfTextAtSize(rest, size)
          }
          push(rest, font, c, !!r.strike)
        }
      }
    }
    return lines
  }

  drawLine(line: Line, x: number, baseline: number, size: number) {
    let cx = x
    for (const p of line.pieces) {
      this.page.drawText(p.text, { x: cx, y: baseline, size, font: p.font, color: p.color })
      if (p.strike) this.page.drawLine({ start: { x: cx, y: baseline + size * 0.3 }, end: { x: cx + p.width, y: baseline + size * 0.3 }, thickness: 0.6, color: p.color })
      cx += p.width
    }
  }

  /** A wrapped paragraph at `x`, breaking across pages line by line. */
  text(runs: Run[], opts: { size?: number; x?: number; width?: number; color?: RGB; after?: number; marker?: string; bar?: boolean } = {}) {
    const size = opts.size ?? 10
    const lh = size * 1.42
    const x = opts.x ?? LEFT
    const markerW = opts.marker ? this.f.regular.widthOfTextAtSize(this.clean(opts.marker), size) + 6 : 0
    const lines = this.wrap(runs, size, (opts.width ?? LEFT + WIDTH - x) - markerW, opts.color)
    lines.forEach((line, i) => {
      this.need(lh)
      const baseline = this.y - size
      if (i === 0 && opts.marker) this.page.drawText(this.clean(opts.marker), { x, y: baseline, size, font: this.f.regular, color: opts.color ?? INK })
      if (opts.bar) this.page.drawRectangle({ x: x - 10, y: this.y - lh, width: 2, height: lh, color: RULE })
      this.drawLine(line, x + markerW, baseline, size)
      this.y -= lh
    })
    this.y -= opts.after ?? 6
  }

  /** A table with wrapped cells. Rows never split; the header repeats on each new page. */
  table(header: Run[][] | null, rows: Run[][][], fractions: number[], opts: { size?: number; shadeFirstColumn?: boolean; x?: number } = {}) {
    const size = opts.size ?? 9
    const lh = size * 1.35
    const pad = 5
    const x0 = opts.x ?? LEFT
    const total = LEFT + WIDTH - x0
    const widths = fractions.map((f) => f * total)
    const layoutRow = (cells: Run[][], bold: boolean) => {
      const wrapped = widths.map((w, i) => this.wrap((cells[i] ?? []).map((r) => ({ ...r, bold: r.bold || bold })), size, w - pad * 2))
      return { wrapped, height: Math.max(...wrapped.map((l) => l.length)) * lh + pad * 2 }
    }
    const drawRow = (row: ReturnType<typeof layoutRow>, shaded: boolean) => {
      let x = x0
      row.wrapped.forEach((lines, i) => {
        const w = widths[i]!
        const fill = shaded || (opts.shadeFirstColumn && i === 0)
        this.page.drawRectangle({ x, y: this.y - row.height, width: w, height: row.height, borderColor: RULE, borderWidth: 0.5, ...(fill ? { color: SHADE } : {}) })
        lines.forEach((line, n) => this.drawLine(line, x + pad, this.y - pad - size - n * lh + 1.5, size))
        x += w
      })
      this.y -= row.height
    }
    const head = header ? layoutRow(header, true) : null
    if (head) { this.need(head.height + lh * 2); drawRow(head, true) }
    for (const cells of rows) {
      const row = layoutRow(cells, false)
      if (this.y - row.height < BOTTOM) {
        this.newPage()
        if (head) drawRow(head, true)
      }
      drawRow(row, false)
    }
    this.y -= 10
  }

  blocks(blocks: Block[], x = LEFT, quote = false) {
    const color = quote ? MUTED : INK
    for (const b of blocks) {
      if (b.kind === 'heading') {
        const size = [15, 13, 11.5, 10.5, 10, 10][Math.min(b.depth, 6) - 1]!
        this.y -= b.depth <= 2 ? 10 : 6
        this.need(size * 1.4 + 30) // keep a heading with the first lines after it
        this.text(b.runs.map((r) => ({ ...r, bold: true })), { size, x, color, after: 4, bar: quote })
      } else if (b.kind === 'paragraph') {
        this.text(b.runs, { x, color, bar: quote })
      } else if (b.kind === 'rule') {
        this.need(12)
        this.page.drawLine({ start: { x, y: this.y - 6 }, end: { x: LEFT + WIDTH, y: this.y - 6 }, thickness: 0.6, color: RULE })
        this.y -= 14
      } else if (b.kind === 'code') {
        const size = 8.5
        const lh = size * 1.4
        for (const raw of b.text.split('\n')) {
          for (const line of this.wrap([{ text: raw.replace(/ /g, ' ') || ' ', code: true }], size, LEFT + WIDTH - x - 12)) {
            this.need(lh)
            this.page.drawRectangle({ x, y: this.y - lh, width: LEFT + WIDTH - x, height: lh, color: SHADE })
            this.drawLine(line, x + 6, this.y - size - 1, size)
            this.y -= lh
          }
        }
        this.y -= 8
      } else if (b.kind === 'quote') {
        this.blocks(b.blocks, x + 12, true)
      } else if (b.kind === 'list') {
        b.items.forEach((item, i) => {
          const marker = (item.checked === null ? '' : item.checked ? '[x] ' : '[ ] ') + (b.ordered ? `${b.start + i}.` : item.checked === null ? '•' : '')
          const [first, ...rest] = item.blocks
          if (first?.kind === 'paragraph') this.text(first.runs, { x, color, marker: marker.trim(), after: 3, bar: quote })
          else this.text([], { x, color, marker: marker.trim(), after: 0 })
          const nested = first && first.kind !== 'paragraph' ? [first, ...rest] : rest
          if (nested.length) this.blocks(nested, x + 16, quote)
        })
        this.y -= 4
      } else if (b.kind === 'table') {
        const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length), 1)
        const natural = Array.from({ length: cols }, (_, i) => Math.max(40, ...[b.header, ...b.rows].map((r) => Math.min(220, this.f.regular.widthOfTextAtSize(this.clean((r[i] ?? []).map((x) => x.text).join('')), 9)))))
        const sum = natural.reduce((a, n) => a + n, 0)
        this.table(b.header, b.rows, natural.map((n) => n / sum), { x })
      }
    }
  }
}

export async function embedFonts(pdf: PDFDocument): Promise<Fonts> {
  return {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    mono: await pdf.embedFont(StandardFonts.Courier),
  }
}

export async function toPdf(c: ControlledCopy): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${c.number} ${c.title}`)
  pdf.setSubject(UNCONTROLLED)
  pdf.setCreator('Sopee')
  pdf.setProducer('Sopee')
  const f = await embedFonts(pdf)
  const layout = new Layout(pdf, f, new Set(f.regular.getCharacterSet()))

  layout.text([{ text: c.title, bold: true }], { size: 18, after: 10 })
  layout.table(null, controlRows(c).map(([k, v]) => [[{ text: k, bold: true }], [{ text: v }]]), [0.2, 0.8], { shadeFirstColumn: true })
  layout.text([{ text: `Controlled copy: ${c.url}` }], { size: 8, color: MUTED, after: 14 })
  layout.blocks(parseDocument(c.markdown))

  layout.y -= 10
  layout.need(80)
  layout.text([{ text: 'Revision history', bold: true }], { size: 13, after: 6 })
  layout.table(
    [[{ text: 'Version' }], [{ text: 'Effective' }], [{ text: 'Change' }], [{ text: 'Signed' }]],
    c.history.map((h) => [[{ text: h.label }], [{ text: h.effectiveOn }], [{ text: h.summary }], [{ text: h.signatures }]]),
    [0.15, 0.15, 0.3, 0.4],
  )

  const pages = pdf.getPages()
  const head = layout.clean(`${c.org} · ${c.number} · Version ${c.versionLabel}`)
  pages.forEach((page, i) => {
    page.drawText(head, { x: PAGE_W - RIGHT - f.regular.widthOfTextAtSize(head, 8), y: PAGE_H - 36, size: 8, font: f.regular, color: MUTED })
    const foot = layout.clean(`${UNCONTROLLED}   Page ${i + 1} of ${pages.length}`)
    page.drawText(foot, { x: (PAGE_W - f.regular.widthOfTextAtSize(foot, 8)) / 2, y: 34, size: 8, font: f.regular, color: MUTED })
  })
  return pdf.save()
}
