import { PDFDocument, rgb, type PDFFont, type RGB } from 'pdf-lib'
import { Layout, embedFonts } from '../documents/export/pdf'

export interface Certificate {
  number: string
  person: string
  training: string
  workspace: string
  completedOn: string
  /** Printed only when the training lets anyone check its certificates */
  checkUrl: string | null
}

const W = 792
const H = 612
const INK = rgb(0.07, 0.08, 0.1)
const MUTED = rgb(0.42, 0.45, 0.5)
const RULE = rgb(0.79, 0.8, 0.82)

export async function certificatePdf(c: Certificate): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Certificate of completion: ${c.training}`)
  pdf.setCreator('Sopee')
  pdf.setProducer('Sopee')
  const f = await embedFonts(pdf)
  const l = new Layout(pdf, f, new Set(f.regular.getCharacterSet()), [W, H])
  const page = l.page
  page.drawRectangle({ x: 36, y: 36, width: W - 72, height: H - 72, borderColor: RULE, borderWidth: 1 })

  let y = H - 104
  const centred = (text: string, size: number, font: PDFFont, color: RGB, gap: number, maxLines = 1) => {
    const lines = l.wrap([{ text, bold: font === f.bold }], size, W - 200, color).slice(0, maxLines)
    for (const line of lines) {
      l.drawLine(line, (W - line.width) / 2, y, size)
      y -= size * 1.25
    }
    y -= gap
  }
  centred(c.workspace, 12, f.regular, MUTED, 34)
  centred('Certificate of completion', 34, f.bold, INK, 30)
  centred('This certificate is awarded to', 13, f.regular, MUTED, 12)
  centred(c.person, 28, f.bold, INK, 18, 2)
  centred('for completing', 13, f.regular, MUTED, 12)
  centred(c.training, 20, f.bold, INK, 0, 3)

  const facts: [string, string][] = [['Completed', c.completedOn], ['Certificate number', c.number]]
  facts.forEach(([label, value], i) => {
    const cx = (W * (i + 1)) / (facts.length + 1)
    const lt = l.clean(label)
    const vt = l.clean(value)
    page.drawText(lt, { x: cx - f.regular.widthOfTextAtSize(lt, 9) / 2, y: 132, size: 9, font: f.regular, color: MUTED })
    page.drawText(vt, { x: cx - f.bold.widthOfTextAtSize(vt, 12) / 2, y: 114, size: 12, font: f.bold, color: INK })
  })
  if (c.checkUrl) {
    const t = l.clean(`Check this certificate at ${c.checkUrl}`)
    page.drawText(t, { x: (W - f.regular.widthOfTextAtSize(t, 9)) / 2, y: 62, size: 9, font: f.regular, color: MUTED })
  }
  return pdf.save()
}
