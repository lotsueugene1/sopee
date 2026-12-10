import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import type { Heading, Root, RootContent } from 'mdast'

/**
 * Split an SOP written in Markdown into sections, one per heading.
 *
 * Sections are the unit of retrieval, diffing and revision: Sopee never
 * proposes a change to a whole document, only to the section a decision
 * affects. A leading number in a heading ("3.2 Refund eligibility") is kept
 * as the section number; otherwise one is derived from the heading outline.
 */

export interface ParsedSection {
  ordinal: number
  depth: number
  number: string
  heading: string
  body: string
}

const NUMBERED = /^(\d+(?:\.\d+)*)\.?\s+(.+)$/

function headingText(node: Heading): string {
  const parts: string[] = []
  const walk = (n: { type: string; value?: string; children?: unknown[] }) => {
    if (typeof n.value === 'string') parts.push(n.value)
    if (Array.isArray(n.children)) n.children.forEach((c) => walk(c as typeof n))
  }
  walk(node as unknown as { type: string; children: unknown[] })
  return parts.join('').replace(/\s+/g, ' ').trim()
}

function stringify(nodes: RootContent[]): string {
  if (nodes.length === 0) return ''
  const root: Root = { type: 'root', children: nodes }
  return String(unified().use(remarkStringify, { bullet: '-', emphasis: '_' }).stringify(root)).trim()
}

export function sectionize(markdown: string, maxDepth = 3): ParsedSection[] {
  const tree = unified().use(remarkParse).parse(markdown) as Root
  const sections: ParsedSection[] = []
  const counters: number[] = []

  let current: { depth: number; number: string; heading: string; nodes: RootContent[] } | null = null
  const preamble: RootContent[] = []

  const flush = () => {
    if (!current) return
    sections.push({
      ordinal: sections.length,
      depth: current.depth,
      number: current.number,
      heading: current.heading,
      body: stringify(current.nodes),
    })
  }

  for (const node of tree.children) {
    if (node.type === 'heading' && node.depth <= maxDepth) {
      flush()
      const text = headingText(node)
      const match = NUMBERED.exec(text)

      counters.length = node.depth
      counters[node.depth - 1] = (counters[node.depth - 1] ?? 0) + 1
      for (let d = 0; d < node.depth - 1; d++) counters[d] ??= 1
      const derived = counters.slice(0, node.depth).join('.')

      current = {
        depth: node.depth,
        number: match ? match[1]! : derived,
        heading: match ? match[2]!.trim() : text,
        nodes: [],
      }
      continue
    }
    if (current) current.nodes.push(node)
    else preamble.push(node)
  }
  flush()

  const intro = stringify(preamble)
  if (intro) {
    sections.unshift({ ordinal: 0, depth: 0, number: '0', heading: 'Introduction', body: intro })
    sections.forEach((s, i) => (s.ordinal = i))
  }

  return sections
}

/** The text that gets embedded and full-text indexed for a section. */
export function sectionSearchText(section: Pick<ParsedSection, 'number' | 'heading' | 'body'>, documentTitle: string): string {
  return `${documentTitle} > ${section.number} ${section.heading}\n\n${section.body}`
}
