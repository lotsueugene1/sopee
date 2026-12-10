/*
 * Converts the HTML that mammoth makes from a Word document into the Markdown Sopee stores.
 * mammoth's output is small and well formed (headings, paragraphs, lists, tables, links, bold,
 * italic), so a little parser covers it, and the same code runs in the browser and in tests.
 * Images and anything Markdown can't hold are dropped and reported.
 */

export type HtmlNode = { type: 'text'; text: string } | { type: 'el'; tag: string; attrs: Record<string, string>; children: HtmlNode[] }

const VOID = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'wbr'])
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', copy: '©', reg: '®', trade: '™' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Parses well-formed HTML into a tree. Unclosed tags close at their parent's end. */
export function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode = { type: 'el', tag: '#root', attrs: {}, children: [] }
  const stack: Extract<HtmlNode, { type: 'el' }>[] = [root as Extract<HtmlNode, { type: 'el' }>]
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g
  let last = 0
  let m: RegExpExecArray | null
  const top = () => stack[stack.length - 1]!
  while ((m = re.exec(html))) {
    if (m.index > last) top().children.push({ type: 'text', text: decodeEntities(html.slice(last, m.index)) })
    last = re.lastIndex
    if (m[0].startsWith('<!--')) continue
    const tag = m[1]!.toLowerCase()
    if (m[0][1] === '/') {
      const at = stack.map((n) => n.tag).lastIndexOf(tag)
      if (at > 0) stack.length = at
      continue
    }
    const attrs: Record<string, string> = {}
    for (const a of (m[2] ?? '').matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1]!.toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '')
    const el: Extract<HtmlNode, { type: 'el' }> = { type: 'el', tag, attrs, children: [] }
    top().children.push(el)
    if (!VOID.has(tag) && !m[3]) stack.push(el)
  }
  if (last < html.length) top().children.push({ type: 'text', text: decodeEntities(html.slice(last)) })
  return (root as Extract<HtmlNode, { type: 'el' }>).children
}

const SAFE_URL = /^(https?:|mailto:)/i

/** Escapes text so Markdown reads it literally. */
function escapeInline(s: string): string {
  return s.replace(/[\\`*_[\]<]/g, (c) => `\\${c}`)
}
/** Escapes what would start a block at the beginning of a line (heading, list, quote). */
function escapeLineStart(s: string): string {
  return s
    .replace(/^(\s*)(#{1,6}\s|>|[-+]\s)/, (_m, sp: string, mark: string) => `${sp}\\${mark}`)
    .replace(/^(\s*\d+)([.)]\s)/, (_m, num: string, mark: string) => `${num}\\${mark}`)
}

export interface HtmlToMarkdownResult {
  markdown: string
  /** The first heading, when the document opens with one used as its title (removed from the text) */
  title: string | null
  warnings: string[]
}

export function htmlToMarkdown(html: string): HtmlToMarkdownResult {
  const nodes = parseHtml(html)
  let images = 0
  let dropped = 0

  // Word's Heading 1 is usually the section level. One leading H1 is the title; several H1s are sections.
  const headings: number[] = []
  const collect = (ns: HtmlNode[]) => ns.forEach((n) => {
    if (n.type !== 'el') return
    const h = /^h([1-6])$/.exec(n.tag)
    if (h) headings.push(Number(h[1]))
    else collect(n.children)
  })
  collect(nodes)
  const h1s = headings.filter((h) => h === 1).length
  const firstBlock = nodes.find((n) => n.type === 'el' || n.text.trim())
  const titleFirst = h1s === 1 && firstBlock?.type === 'el' && firstBlock.tag === 'h1'
  const top = Math.min(...headings.filter((h) => !(titleFirst && h === 1)), 6)
  // The highest section heading becomes ## (a section), the next ### and so on
  const level = (h: number) => Math.min(6, Math.max(2, h - (Number.isFinite(top) ? top : 2) + 2))
  let title: string | null = null

  function inline(ns: HtmlNode[]): string {
    let out = ''
    for (const n of ns) {
      if (n.type === 'text') {
        out += escapeInline(n.text.replace(/\s+/g, ' '))
        continue
      }
      const inner = () => inline(n.children)
      switch (n.tag) {
        case 'strong': case 'b': { const t = inner(); out += t.trim() ? wrap(t, '**') : t; break }
        case 'em': case 'i': { const t = inner(); out += t.trim() ? wrap(t, '_') : t; break }
        case 's': case 'del': case 'strike': { const t = inner(); out += t.trim() ? wrap(t, '~~') : t; break }
        case 'code': out += `\`${textOf(n).replace(/`/g, "'")}\``; break
        case 'br': out += '  \n'; break
        case 'img': images++; break
        case 'a': {
          const t = inner()
          const href = n.attrs.href ?? ''
          out += SAFE_URL.test(href) && t.trim() ? `[${t}](${href.replace(/[()\s]/g, encodeURIComponent)})` : t
          break
        }
        default: out += inner()
      }
    }
    return out
  }

  function list(n: Extract<HtmlNode, { type: 'el' }>, depth: number): string {
    const ordered = n.tag === 'ol'
    let i = Number(n.attrs.start) || 1
    const lines: string[] = []
    for (const li of n.children) {
      if (li.type !== 'el' || li.tag !== 'li') continue
      const own = li.children.filter((c) => !(c.type === 'el' && (c.tag === 'ul' || c.tag === 'ol')))
      const text = own.map((c) => (c.type === 'el' && c.tag === 'p' ? inline(c.children) : inline([c]))).join(' ').replace(/\s+/g, ' ').trim()
      const marker = ordered ? `${i++}.` : '-'
      lines.push(`${'  '.repeat(depth)}${marker} ${text}`)
      for (const sub of li.children) if (sub.type === 'el' && (sub.tag === 'ul' || sub.tag === 'ol')) lines.push(list(sub, depth + 1))
    }
    return lines.join('\n')
  }

  function table(n: Extract<HtmlNode, { type: 'el' }>): string {
    const rows: string[][] = []
    const walk = (x: HtmlNode) => {
      if (x.type !== 'el') return
      if (x.tag === 'tr') rows.push(x.children.filter((c): c is Extract<HtmlNode, { type: 'el' }> => c.type === 'el' && (c.tag === 'td' || c.tag === 'th'))
        .map((c) => blocksToInline(c.children).replace(/\|/g, '\\|')))
      else x.children.forEach(walk)
    }
    walk(n)
    if (!rows.length) return ''
    const width = Math.max(...rows.map((r) => r.length))
    const pad = (r: string[]) => [...r, ...Array(width - r.length).fill('')]
    const [head, ...body] = rows
    return [`| ${pad(head!).join(' | ')} |`, `| ${Array(width).fill('---').join(' | ')} |`, ...body.map((r) => `| ${pad(r).join(' | ')} |`)].join('\n')
  }

  /** Table cells and list items hold paragraphs; flatten them onto one line. */
  function blocksToInline(ns: HtmlNode[]): string {
    return ns.map((c) => (c.type === 'el' && ['p', 'div', 'ul', 'ol', 'li'].includes(c.tag) ? blocksToInline(c.children) : inline([c]))).join(' ').replace(/\s+/g, ' ').trim()
  }

  function blocks(ns: HtmlNode[]): string[] {
    const out: string[] = []
    for (const n of ns) {
      if (n.type === 'text') {
        if (n.text.trim()) out.push(escapeLineStart(escapeInline(n.text.trim())))
        continue
      }
      const h = /^h([1-6])$/.exec(n.tag)
      if (h) {
        const text = inline(n.children).replace(/\s+/g, ' ').trim()
        if (!text) continue
        if (titleFirst && n.tag === 'h1' && title === null && !out.length) {
          title = textOf(n).replace(/\s+/g, ' ').trim()
          continue
        }
        out.push(`${'#'.repeat(level(Number(h[1])))} ${text}`)
        continue
      }
      switch (n.tag) {
        case 'p': case 'div': {
          // A paragraph that only holds an image leaves nothing to keep
          const text = inline(n.children).trim()
          if (text) out.push(escapeLineStart(text))
          break
        }
        case 'ul': case 'ol': { const l = list(n, 0); if (l.trim()) out.push(l); break }
        case 'table': { const t = table(n); if (t) out.push(t); break }
        case 'blockquote': out.push(blocks(n.children).join('\n\n').split('\n').map((l) => `> ${l}`.trimEnd()).join('\n')); break
        case 'pre': out.push(`\`\`\`\n${textOf(n).replace(/```/g, "'''")}\n\`\`\``); break
        case 'hr': out.push('---'); break
        case 'img': images++; break
        case 'br': break
        case 'script': case 'style': case 'head': dropped++; break
        default: out.push(...blocks(n.children))
      }
    }
    return out
  }

  const markdown = blocks(nodes).join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
  const warnings: string[] = []
  if (images) warnings.push(`${images} ${images === 1 ? 'image was' : 'images were'} left out. Sopee documents hold text only; link to images stored elsewhere.`)
  if (dropped) warnings.push('Some embedded content could not be imported.')
  return { markdown: markdown ? `${markdown}\n` : '', title, warnings }
}

function wrap(t: string, mark: string): string {
  // Markdown emphasis can't start or end with a space: keep the spaces outside the marks
  const lead = /^\s*/.exec(t)![0]
  const trail = /\s*$/.exec(t)![0]
  return `${lead}${mark}${t.trim()}${mark}${trail}`
}

function textOf(n: HtmlNode): string {
  return n.type === 'text' ? n.text : n.children.map(textOf).join('')
}
