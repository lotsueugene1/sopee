import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel, LevelFormat, Packer, PageNumber, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, WidthType, type IParagraphOptions, type ParagraphChild,
} from 'docx'
import { parseDocument, type Block, type Run } from './model'
import { UNCONTROLLED, controlRows, type ControlledCopy } from './controlled-copy'

/* A controlled copy as a Word document: the control box, the text, then the revision history. */

const FONT = 'Calibri'
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]
const thin = { style: BorderStyle.SINGLE, size: 4, color: 'C9CCD1' }
const borders = { top: thin, bottom: thin, left: thin, right: thin }

function textRuns(rs: Run[], extra: { bold?: boolean; size?: number } = {}): ParagraphChild[] {
  return rs.flatMap((r): ParagraphChild[] => {
    const parts = r.text.split('\n')
    const make = (text: string, i: number) => new TextRun({
      text, bold: r.bold || extra.bold, italics: r.italic, strike: r.strike, size: extra.size,
      font: r.code ? 'Consolas' : undefined, break: i > 0 ? 1 : undefined, ...(r.link ? { style: 'Hyperlink' } : {}),
    })
    const items = parts.map(make)
    return r.link ? [new ExternalHyperlink({ link: r.link, children: items })] : items
  })
}

let listInstance = 0
function render(blocks: Block[], level = 0, quote = false): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = []
  const para = (opts: IParagraphOptions) => new Paragraph({ ...opts, ...(quote ? { indent: { left: 360 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'C9CCD1', space: 8 } } } : {}) })
  for (const b of blocks) {
    if (b.kind === 'heading') out.push(new Paragraph({ heading: HEADINGS[Math.min(b.depth, 6) - 1], children: textRuns(b.runs) }))
    else if (b.kind === 'paragraph') out.push(para({ children: textRuns(b.runs), spacing: { after: 120 } }))
    else if (b.kind === 'rule') out.push(new Paragraph({ border: { bottom: thin }, spacing: { after: 120 } }))
    else if (b.kind === 'code') out.push(...b.text.split('\n').map((line) => new Paragraph({ shading: { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' }, children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 18 })] })))
    else if (b.kind === 'quote') out.push(...render(b.blocks, level, true))
    else if (b.kind === 'list') {
      const instance = ++listInstance
      for (const item of b.items) {
        const [first, ...rest] = item.blocks
        const box = item.checked === null ? [] : [new TextRun({ text: item.checked ? '☑ ' : '☐ ' })]
        const firstRuns = first && first.kind === 'paragraph' ? first.runs : []
        out.push(para({
          numbering: { reference: b.ordered ? 'numbers' : 'bullets', level: Math.min(level, 4), instance },
          children: [...box, ...textRuns(firstRuns)], spacing: { after: 60 },
        }))
        const nested = first && first.kind !== 'paragraph' ? [first, ...rest] : rest
        out.push(...render(nested, level + 1, quote))
      }
    } else if (b.kind === 'table') {
      const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length), 1)
      const row = (cells: Run[][], head: boolean) => new TableRow({
        tableHeader: head,
        children: Array.from({ length: cols }, (_, i) => new TableCell({
          borders, ...(head ? { shading: { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' } } : {}),
          children: [new Paragraph({ children: textRuns(cells[i] ?? [], { bold: head }) })],
        })),
      })
      out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(b.header, true), ...b.rows.map((r) => row(r, false))] }))
      out.push(new Paragraph({ spacing: { after: 120 } }))
    }
  }
  return out
}

function factTable(rows: [string, string][]) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(([k, v]) => new TableRow({ children: [
      new TableCell({ borders, width: { size: 22, type: WidthType.PERCENTAGE }, shading: { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' }, children: [new Paragraph({ children: [new TextRun({ text: k, bold: true, size: 18 })] })] }),
      new TableCell({ borders, children: v.split('\n').map((line) => new Paragraph({ children: [new TextRun({ text: line, size: 18 })] })) }),
    ] })),
  })
}

export async function toDocx(c: ControlledCopy): Promise<Buffer> {
  listInstance = 0
  const levels = (format: (typeof LevelFormat)[keyof typeof LevelFormat], text: (n: number) => string) =>
    Array.from({ length: 5 }, (_, n) => ({ level: n, format, text: text(n), alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (n + 1), hanging: 260 } } } }))
  const history = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: ['Version', 'Effective', 'Change', 'Signed'].map((h) => new TableCell({ borders, shading: { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' }, children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 18 })] })] })) }),
      ...c.history.map((h) => new TableRow({ children: [h.label, h.effectiveOn, h.summary, h.signatures].map((t) => new TableCell({ borders, children: [new Paragraph({ children: [new TextRun({ text: t, size: 18 })] })] })) })),
    ],
  })
  const doc = new Document({
    creator: 'Sopee', title: `${c.number} ${c.title}`, description: UNCONTROLLED,
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    numbering: { config: [
      { reference: 'bullets', levels: levels(LevelFormat.BULLET, (n) => ['•', '◦', '▪', '•', '◦'][n]!) },
      { reference: 'numbers', levels: levels(LevelFormat.DECIMAL, (n) => `%${n + 1}.`) },
    ] },
    sections: [{
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${c.org} · ${c.number} · Version ${c.versionLabel}`, size: 16, color: '6B7280' })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
        new TextRun({ text: `${UNCONTROLLED} Page `, size: 16, color: '6B7280' }),
        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '6B7280' }),
        new TextRun({ text: ' of ', size: 16, color: '6B7280' }),
        new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '6B7280' }),
      ] })] }) },
      children: [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: c.title })] }),
        factTable(controlRows(c)),
        new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: `Controlled copy: ${c.url}`, size: 16, color: '6B7280' })] }),
        ...render(parseDocument(c.markdown)),
        new Paragraph({ heading: HeadingLevel.HEADING_2, pageBreakBefore: false, children: [new TextRun({ text: 'Revision history' })] }),
        history,
      ],
    }],
  })
  return Packer.toBuffer(doc)
}
