/*
 * Splits a section into passages for embedding. Passages follow the text's own structure:
 * paragraphs first, then sentences, then (only for a run-on sentence) a hard cut. Consecutive
 * passages overlap a little, so a sentence near a boundary is whole in at least one of them.
 * Each passage is embedded with the document and section names in front of it, which is what
 * lets "refund window" find a paragraph that only says "30 days".
 */

export interface ChunkOptions {
  /** Passage length to aim for, in characters (~4 characters per token) */
  target: number
  /** Characters of the previous passage repeated at the start of the next */
  overlap: number
}

export const DEFAULT_CHUNKING: ChunkOptions = { target: 1400, overlap: 200 }

function sentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^.!?]+(?:[.!?]+["”’)\]]*|$)\s*/g) ?? [paragraph]
  return parts.map((s) => s.trim()).filter(Boolean)
}

function hardSplit(text: string, size: number): string[] {
  const out: string[] = []
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size))
  return out
}

/** The text's pieces, none longer than `target`, in order. */
function pieces(text: string, target: number): string[] {
  const out: string[] = []
  for (const para of text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    if (para.length <= target) out.push(para)
    else for (const s of sentences(para)) out.push(...(s.length <= target ? [s] : hardSplit(s, target)))
  }
  return out
}

/** Passages of a section body. A blank body has none. */
export function chunkText(body: string, opts: ChunkOptions = DEFAULT_CHUNKING): string[] {
  const text = body.replace(/\r\n?/g, '\n').trim()
  if (!text) return []
  if (text.length <= opts.target * 1.25) return [text]

  const chunks: string[] = []
  let current = ''
  for (const piece of pieces(text, opts.target)) {
    const joined = current ? `${current}\n\n${piece}` : piece
    if (joined.length <= opts.target || !current) {
      current = joined
      continue
    }
    chunks.push(current)
    // Carry the end of the last passage over, starting at a word boundary
    const tail = current.slice(-opts.overlap)
    const carry = tail.includes(' ') ? tail.slice(tail.indexOf(' ') + 1) : ''
    current = carry ? `${carry}\n\n${piece}` : piece
  }
  if (current) chunks.push(current)
  return chunks
}

/** What gets embedded for one passage: where it comes from, then the passage. */
export function passageContent(doc: { number: string; title: string }, section: { number: string | null; heading: string | null }, passage: string): string {
  const where = [section.number ? `§${section.number}` : '', section.heading ?? ''].filter(Boolean).join(' ')
  return `${doc.number} ${doc.title}${where ? `\n${where}` : ''}\n\n${passage}`
}

/** The passage itself, without the names passageContent put in front of it. */
export const passageBody = (content: string) => content.replace(/^[^\n]*\n(?:[^\n]+\n)?\n/, '')
