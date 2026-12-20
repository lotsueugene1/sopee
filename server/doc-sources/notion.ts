import type { SourceDocument } from '#shared/integrations'
import { levelHeadings } from '#shared/utils/level-headings'
import { appHost } from '../utils/app-hosts'
import { SourceError, sourceFetch, type DocSource } from './fetch'

const VERSION = '2022-06-28'
/** A page's blocks are read a hundred at a time; this many at most, so one page can't run on */
const MAX_BLOCKS = 2000
const MAX_DEPTH = 4

interface RichText { plain_text: string; href?: string | null; annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; code?: boolean } }
export interface NotionBlock {
  id: string
  type: string
  has_children?: boolean
  children?: NotionBlock[]
  [key: string]: unknown
}

const api = (path: string) => `${appHost('notion', 'api')}/v1${path}`
const call = (token: string, path: string, init: RequestInit = {}) =>
  sourceFetch(api(path), { ...init, token, headers: { 'notion-version': VERSION, ...(init.body ? { 'content-type': 'application/json' } : {}) } })

/** Text with its bold, italic, struck-through, code and links kept as Markdown */
export function richText(parts: RichText[] | undefined): string {
  return (parts ?? []).map((p) => {
    const text = p.plain_text ?? ''
    if (!text.trim()) return text
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!
    let out = core!
    const a = p.annotations ?? {}
    if (a.code) out = `\`${out}\``
    if (a.bold) out = `**${out}**`
    if (a.italic) out = `*${out}*`
    if (a.strikethrough) out = `~~${out}~~`
    if (p.href) out = `[${out}](${p.href})`
    return `${lead}${out}${trail}`
  }).join('')
}

const titleOf = (page: { properties?: Record<string, { type?: string; title?: RichText[] }> }) => {
  const prop = Object.values(page.properties ?? {}).find((p) => p?.type === 'title')
  return (prop?.title ?? []).map((t) => t.plain_text).join('').trim()
}

/** A page's blocks as Markdown, and what couldn't come along */
export function blocksToMarkdown(blocks: NotionBlock[]): { markdown: string; warnings: string[] } {
  let files = 0
  const subpages: string[] = []
  const lines: string[] = []

  const body = (b: NotionBlock) => b[b.type] as { rich_text?: RichText[]; checked?: boolean; language?: string; title?: string; url?: string; expression?: string; cells?: RichText[][]; has_column_header?: boolean } | undefined
  const push = (text: string, indent: string) => lines.push(...text.split('\n').map((l) => (l ? indent + l : l)))

  function walk(list: NotionBlock[], indent: string) {
    for (const b of list) {
      const v = body(b) ?? {}
      const text = richText(v.rich_text)
      const kids = b.children ?? []
      const block = (t: string) => {
        push(t, indent)
        lines.push('')
      }
      switch (b.type) {
        case 'heading_1': block(`# ${text}`); walk(kids, indent); break
        case 'heading_2': block(`## ${text}`); walk(kids, indent); break
        case 'heading_3': block(`### ${text}`); walk(kids, indent); break
        case 'paragraph': if (text.trim()) block(text); walk(kids, indent); break
        case 'toggle': block(text); walk(kids, indent); break
        case 'bulleted_list_item':
        case 'numbered_list_item':
        case 'to_do': {
          const mark = b.type === 'bulleted_list_item' ? '- ' : b.type === 'numbered_list_item' ? '1. ' : v.checked ? '- [x] ' : '- [ ] '
          push(`${mark}${text}`, indent)
          walk(kids, indent + ' '.repeat(mark === '1. ' ? 3 : 2))
          if (!indent && list[list.indexOf(b) + 1]?.type !== b.type) lines.push('')
          break
        }
        case 'quote':
        case 'callout': block(`> ${text.replace(/\n/g, '\n> ')}`); walk(kids, indent); break
        case 'code': block(`\`\`\`${v.language && v.language !== 'plain text' ? v.language : ''}\n${(v.rich_text ?? []).map((t) => t.plain_text).join('')}\n\`\`\``); break
        case 'equation': block(`\`${v.expression ?? ''}\``); break
        case 'divider': block('---'); break
        case 'bookmark':
        case 'embed':
        case 'link_preview': if (v.url) block(`[${v.url}](${v.url})`); break
        case 'table': {
          const rows = kids.filter((k) => k.type === 'table_row').map((k) => (body(k)?.cells ?? []).map((c) => richText(c).replace(/\|/g, '\\|').replace(/\n/g, ' ')))
          if (!rows.length) break
          const width = Math.max(...rows.map((r) => r.length))
          const row = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`
          const [head, ...rest] = v.has_column_header ? rows : [Array.from({ length: width }, () => ''), ...rows]
          block([row(head!), row(Array.from({ length: width }, () => '---')), ...rest.map(row)].join('\n'))
          break
        }
        case 'column_list':
        case 'column':
        case 'synced_block': walk(kids, indent); break
        case 'child_page':
        case 'child_database': subpages.push(v.title || 'Untitled'); break
        case 'image':
        case 'video':
        case 'file':
        case 'pdf':
        case 'audio': files++; break
        default: break
      }
    }
  }
  walk(blocks, '')

  const warnings: string[] = []
  if (files) warnings.push(`${files} ${files === 1 ? 'picture or file was' : 'pictures or files were'} left out: Sopee keeps text.`)
  if (subpages.length) warnings.push(`Pages inside it weren’t imported: ${subpages.slice(0, 3).map((t) => `“${t}”`).join(', ')}${subpages.length > 3 ? '…' : ''}. Import each one on its own.`)
  return { markdown: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), warnings }
}

async function children(token: string, id: string, state: { count: number }, depth: number): Promise<NotionBlock[]> {
  const out: NotionBlock[] = []
  let cursor: string | undefined
  do {
    const params = new URLSearchParams({ page_size: '100', ...(cursor ? { start_cursor: cursor } : {}) })
    const page = await (await call(token, `/blocks/${id}/children?${params}`)).json() as { results?: NotionBlock[]; has_more?: boolean; next_cursor?: string | null }
    for (const b of page.results ?? []) {
      if (++state.count > MAX_BLOCKS) throw new SourceError('too_large', 'too many blocks')
      out.push(b)
    }
    cursor = page.has_more && page.next_cursor ? page.next_cursor : undefined
  } while (cursor)
  if (depth < MAX_DEPTH) {
    for (const b of out) {
      if (b.has_children && b.type !== 'child_page' && b.type !== 'child_database') b.children = await children(token, b.id, state, depth + 1)
    }
  }
  return out
}

export const notion: DocSource = {
  async list(token, query) {
    const r = await call(token, '/search', {
      method: 'POST',
      body: JSON.stringify({ query: query.trim(), filter: { property: 'object', value: 'page' }, sort: { direction: 'descending', timestamp: 'last_edited_time' }, page_size: 25 }),
    })
    const body = await r.json() as { results?: { id: string; url?: string; last_edited_time?: string; archived?: boolean; in_trash?: boolean; properties?: Record<string, { type?: string; title?: RichText[] }> }[] }
    return (body.results ?? [])
      .filter((p) => !p.archived && !p.in_trash)
      .map((p): SourceDocument => ({ id: p.id, title: titleOf(p) || 'Untitled', editedAt: p.last_edited_time ?? null, url: p.url ?? null }))
  },

  async read(token, id) {
    if (!/^[0-9a-f-]{32,36}$/i.test(id)) throw new SourceError('not_found', 'not a Notion page id')
    const page = await (await call(token, `/pages/${id}`)).json() as { url?: string; properties?: Record<string, { type?: string; title?: RichText[] }> }
    const { markdown, warnings } = blocksToMarkdown(await children(token, id, { count: 0 }, 1))
    return { title: titleOf(page) || 'Untitled', markdown: levelHeadings(markdown).markdown, url: page.url ?? null, warnings }
  },
}
