import { diffArrays, diffWords } from 'diff'

/**
 * Split-view diff for SOP prose.
 *
 * Prose wraps across lines, so a unified +/- diff is hard to read. Instead we
 * align paragraphs (blocks) side by side, and inside a changed pair mark the
 * changed words. A removed block followed directly by an added block is
 * treated as a modification of the same paragraph, not as two unrelated rows.
 */

export type RowKind = 'same' | 'del' | 'add' | 'mod'

export interface Segment {
  text: string
  changed: boolean
}

export interface DiffRow {
  kind: RowKind
  left: Segment[] | null
  right: Segment[] | null
}

export interface DiffStats {
  added: number
  removed: number
  modified: number
}

/** A line that starts its own Markdown line: list item, quote, table row, heading or fence */
const OWN_LINE = /^\s*(?:[-*+]\s|\d+[.)]\s|>|\||#{1,6}\s|```|~~~)/
/** Lines nothing joins onto: headings, table rows and fences end where they end */
const ENDS_LINE = /^\s*(?:#{1,6}\s|\||```|~~~)/

/**
 * Blocks are what blank lines separate. Inside a block, soft-wrapped prose is joined into one
 * line, but list items, table rows, quotes and headings keep their own lines, and a fenced code
 * block stays exactly as written (blank lines included), so each block still reads as Markdown.
 */
export function toBlocks(text: string): string[] {
  const blocks: string[] = []
  let lines: string[] = []
  let fence: string | null = null
  const flush = () => {
    const block = lines.join('\n').trim()
    if (block) blocks.push(block)
    lines = []
  }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      lines.push(line)
      if (line.trim().startsWith(fence)) fence = null
      continue
    }
    const opens = /^\s*(```|~~~)/.exec(line)
    if (opens) {
      lines.push(line)
      fence = opens[1]!
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    const prev = lines[lines.length - 1]
    if (prev !== undefined && !OWN_LINE.test(line) && !ENDS_LINE.test(prev)) lines[lines.length - 1] = `${prev.trimEnd()} ${line.trim()}`
    else lines.push(line.trimEnd())
  }
  flush()
  return blocks
}

function whole(text: string, changed: boolean): Segment[] {
  return [{ text, changed }]
}

function markPair(before: string, after: string): { left: Segment[]; right: Segment[] } {
  const left: Segment[] = []
  const right: Segment[] = []
  for (const part of diffWords(before, after)) {
    if (part.added) right.push({ text: part.value, changed: true })
    else if (part.removed) left.push({ text: part.value, changed: true })
    else {
      left.push({ text: part.value, changed: false })
      right.push({ text: part.value, changed: false })
    }
  }
  return { left, right }
}

export function diffRows(before: string, after: string): DiffRow[] {
  const changes = diffArrays(toBlocks(before), toBlocks(after))
  const rows: DiffRow[] = []

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i]!
    const next = changes[i + 1]

    if (!change.added && !change.removed) {
      for (const block of change.value) rows.push({ kind: 'same', left: whole(block, false), right: whole(block, false) })
      continue
    }

    if (change.removed && next?.added) {
      const removed = change.value
      const added = next.value
      const pairs = Math.max(removed.length, added.length)
      for (let j = 0; j < pairs; j++) {
        const a = removed[j]
        const b = added[j]
        if (a !== undefined && b !== undefined) rows.push({ kind: 'mod', ...markPair(a, b) })
        else if (a !== undefined) rows.push({ kind: 'del', left: whole(a, true), right: null })
        else if (b !== undefined) rows.push({ kind: 'add', left: null, right: whole(b, true) })
      }
      i++
      continue
    }

    for (const block of change.value) {
      rows.push(change.removed ? { kind: 'del', left: whole(block, true), right: null } : { kind: 'add', left: null, right: whole(block, true) })
    }
  }

  return rows
}

export function diffStats(rows: DiffRow[]): DiffStats {
  return {
    added: rows.filter((r) => r.kind === 'add').length,
    removed: rows.filter((r) => r.kind === 'del').length,
    modified: rows.filter((r) => r.kind === 'mod').length,
  }
}
