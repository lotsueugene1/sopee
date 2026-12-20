import { describe, expect, it } from 'vitest'
import { levelHeadings } from '#shared/utils/level-headings'
import { cleanExport } from '../../server/doc-sources/google-docs'
import { blocksToMarkdown, richText, type NotionBlock } from '../../server/doc-sources/notion'

const t = (plain_text: string, annotations = {}, href: string | null = null) => ({ plain_text, annotations, href })
let n = 0
const b = (type: string, value: Record<string, unknown>, children?: NotionBlock[]): NotionBlock => ({ id: `b${++n}`, type, has_children: !!children, children, [type]: value })

describe('levelHeadings', () => {
  it('makes the highest heading a section, and a single leading # the title', () => {
    expect(levelHeadings('# Refunds\n\n## 1. Purpose\n\nText')).toEqual({ title: 'Refunds', markdown: '## 1. Purpose\n\nText' })
    expect(levelHeadings('# A\n\ntext\n\n# B\n\nmore')).toEqual({ title: null, markdown: '## A\n\ntext\n\n## B\n\nmore' })
    expect(levelHeadings('### Deep\n\n#### Deeper\n\n##### Deepest').markdown).toBe('## Deep\n\n### Deeper\n\n#### Deepest')
  })
  it('leaves code blocks alone', () => {
    expect(levelHeadings('# One\n\n```\n# not a heading\n```\n\n# Two').markdown).toBe('## One\n\n```\n# not a heading\n```\n\n## Two')
  })
})

describe('Google Docs export', () => {
  it('drops the pictures Drive puts at the end as data URLs, and counts them', () => {
    const md = '# Purpose\n\nText\n\n![][image1]\n\nMore\n\n[image1]: <data:image/png;base64,AAAA>\n'
    expect(cleanExport(md)).toEqual({ markdown: '# Purpose\n\nText\n\nMore', images: 1 })
  })
})

describe('Notion pages', () => {
  it('keeps bold, italic, code, strike-through and links, with spaces outside the marks', () => {
    expect(richText([t('Refunds within '), t('30 days ', { bold: true }), t('need '), t('a receipt', { italic: true }, 'https://example.com')]))
      .toBe('Refunds within **30 days** need [*a receipt*](https://example.com)')
    expect(richText([t('#it-help', { code: true }), t(' or '), t('old', { strikethrough: true })])).toBe('`#it-help` or ~~old~~')
  })

  it('turns headings, lists, to-dos, tables, quotes and code into Markdown', () => {
    const { markdown, warnings } = blocksToMarkdown([
      b('heading_1', { rich_text: [t('Eligibility')] }),
      b('bulleted_list_item', { rich_text: [t('Within 30 days')] }, [b('bulleted_list_item', { rich_text: [t('Sale items: 14 days')] })]),
      b('bulleted_list_item', { rich_text: [t('With a receipt')] }),
      b('heading_2', { rich_text: [t('Steps')] }),
      b('numbered_list_item', { rich_text: [t('Check the item')] }),
      b('numbered_list_item', { rich_text: [t('Refund it')] }),
      b('to_do', { rich_text: [t('Log it')], checked: true }),
      b('callout', { rich_text: [t('Over $500 needs a manager.')] }),
      b('table', { has_column_header: true }, [
        b('table_row', { cells: [[t('Paid with')], [t('Refunded to')]] }),
        b('table_row', { cells: [[t('Card')], [t('The | same card')]] }),
      ]),
      b('code', { rich_text: [t('npm run seed')], language: 'shell' }),
      b('divider', {}),
      b('toggle', { rich_text: [t('More')] }, [b('paragraph', { rich_text: [t('Hidden text')] })]),
    ])
    expect(markdown).toBe([
      '# Eligibility', '', '- Within 30 days', '  - Sale items: 14 days', '- With a receipt', '', '## Steps', '', '1. Check the item', '1. Refund it', '', '- [x] Log it', '',
      '> Over $500 needs a manager.', '', '| Paid with | Refunded to |', '| --- | --- |', '| Card | The \\| same card |', '', '```shell', 'npm run seed', '```', '', '---', '', 'More', '', 'Hidden text',
    ].join('\n'))
    expect(warnings).toEqual([])
  })

  it('says what was left out: pictures, files and pages inside it', () => {
    const { warnings } = blocksToMarkdown([
      b('paragraph', { rich_text: [t('Text')] }), b('image', {}), b('file', {}), b('child_page', { title: 'Old notes' }),
    ])
    expect(warnings).toEqual(['2 pictures or files were left out: Sopee keeps text.', 'Pages inside it weren’t imported: “Old notes”. Import each one on its own.'])
  })
})
