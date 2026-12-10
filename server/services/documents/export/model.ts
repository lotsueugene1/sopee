import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { PhrasingContent, Root, RootContent } from 'mdast'

/*
 * A document's Markdown as a small block model that the Word and PDF writers both render, so the
 * two exports always agree on what the document says.
 */

export interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; link?: string }
export interface ListItem { checked: boolean | null; blocks: Block[] }
export type Block =
  | { kind: 'heading'; depth: number; runs: Run[] }
  | { kind: 'paragraph'; runs: Run[] }
  | { kind: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'code'; text: string }
  | { kind: 'table'; header: Run[][]; rows: Run[][][] }
  | { kind: 'rule' }

type Marks = Omit<Run, 'text'>

function runs(nodes: PhrasingContent[], marks: Marks = {}): Run[] {
  const out: Run[] = []
  for (const n of nodes) {
    switch (n.type) {
      case 'text': out.push({ text: n.value.replace(/\s*\n\s*/g, ' '), ...marks }); break
      case 'strong': out.push(...runs(n.children, { ...marks, bold: true })); break
      case 'emphasis': out.push(...runs(n.children, { ...marks, italic: true })); break
      case 'delete': out.push(...runs(n.children, { ...marks, strike: true })); break
      case 'inlineCode': out.push({ text: n.value, ...marks, code: true }); break
      case 'link': out.push(...runs(n.children, { ...marks, link: /^(https?:|mailto:)/i.test(n.url) ? n.url : undefined })); break
      case 'break': out.push({ text: '\n', ...marks }); break
      case 'image': out.push({ text: `[Image${n.alt ? `: ${n.alt}` : ''}]`, ...marks, italic: true }); break
      case 'html': out.push({ text: n.value, ...marks }); break
      default: if ('children' in n) out.push(...runs((n as { children: PhrasingContent[] }).children, marks))
    }
  }
  return out
}

function blocks(nodes: RootContent[]): Block[] {
  const out: Block[] = []
  for (const n of nodes) {
    switch (n.type) {
      case 'heading': out.push({ kind: 'heading', depth: n.depth, runs: runs(n.children) }); break
      case 'paragraph': out.push({ kind: 'paragraph', runs: runs(n.children) }); break
      case 'list': out.push({
        kind: 'list', ordered: !!n.ordered, start: n.start ?? 1,
        items: n.children.map((li) => ({ checked: li.checked ?? null, blocks: blocks(li.children as RootContent[]) })),
      }); break
      case 'blockquote': out.push({ kind: 'quote', blocks: blocks(n.children as RootContent[]) }); break
      case 'code': out.push({ kind: 'code', text: n.value }); break
      case 'table': {
        const [head, ...body] = n.children
        out.push({ kind: 'table', header: (head?.children ?? []).map((c) => runs(c.children)), rows: body.map((r) => r.children.map((c) => runs(c.children))) })
        break
      }
      case 'thematicBreak': out.push({ kind: 'rule' }); break
      case 'html': out.push({ kind: 'paragraph', runs: [{ text: n.value }] }); break
      default: break
    }
  }
  return out
}

export function parseDocument(markdown: string): Block[] {
  const processor = unified().use(remarkParse).use(remarkGfm)
  return blocks((processor.runSync(processor.parse(markdown)) as Root).children)
}

export const plain = (rs: Run[]) => rs.map((r) => r.text).join('')
