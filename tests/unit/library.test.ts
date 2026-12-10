import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { TEMPLATES, TEMPLATE_HINT, addMonths, daysBetween, intervalLabel, isDepartmentCode, nextDocumentNumber, retentionYears, reviewState, suggestCode, uniqueCode, unfilledSections } from '#shared/library'
import { htmlToMarkdown, parseHtml } from '#shared/utils/html-to-markdown'
import { pdfLinesToMarkdown, type PdfLine } from '#shared/utils/pdf-text'
import { csvCell } from '../../server/utils/csv'
import { sectionize } from '../../server/services/documents/sectionize'
import { parseDocument } from '../../server/services/documents/export/model'
import { toDocx } from '../../server/services/documents/export/docx'
import { toPdf } from '../../server/services/documents/export/pdf'
import { toMarkdown } from '../../server/services/documents/export/markdown'
import { UNCONTROLLED, type ControlledCopy } from '../../server/services/documents/export/controlled-copy'
import { outline, unfilledHeadings } from '../../app/utils/library'
import { fromMarkdown } from '../../app/utils/import-file'

describe('review dates', () => {
  it('adds months, clamping to the end of shorter months', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-12-09', 12)).toBe('2027-12-09')
    expect(addMonths('2026-03-15', -13)).toBe('2025-02-15')
  })

  it('counts days across months and years', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysBetween('2026-12-09', '2026-11-09')).toBe(-30)
  })

  it('says whether a review is overdue, due soon or fine', () => {
    expect(reviewState(null, '2026-12-09')).toBe('none')
    expect(reviewState('2026-12-08', '2026-12-09')).toBe('overdue')
    expect(reviewState('2026-12-09', '2026-12-09')).toBe('due_soon')
    expect(reviewState('2027-01-08', '2026-12-09')).toBe('due_soon')
    expect(reviewState('2027-01-09', '2026-12-09')).toBe('ok')
  })

  it('names intervals the way people say them', () => {
    expect(intervalLabel(12)).toMatch(/year/i)
    expect(intervalLabel(6)).toMatch(/6 months/i)
  })
})

describe('departments, numbers and retention', () => {
  it('suggests codes and accepts only valid ones', () => {
    expect(suggestCode('Customer Support')).toMatch(/^[A-Z][A-Z0-9]{1,5}$/)
    expect(suggestCode('')).toBe('')
    expect(isDepartmentCode('OPS')).toBe(true)
    expect(isDepartmentCode('ops')).toBe(false)
    expect(isDepartmentCode('1AB')).toBe(false)
    expect(isDepartmentCode('TOOLONGX')).toBe(false)
  })

  it('previews the next number, past 999 too', () => {
    expect(nextDocumentNumber({ code: 'OPS', nextNumber: 7 })).toBe('OPS-007')
    expect(nextDocumentNumber({ code: 'OPS', nextNumber: 1234 })).toBe('OPS-1234')
    expect(nextDocumentNumber(undefined)).toBe('GEN-…')
  })

  it('keeps documents at least six years when the workspace handles PHI', () => {
    expect(retentionYears(3, false)).toBe(3)
    expect(retentionYears(3, true)).toBe(6)
    expect(retentionYears(10, true)).toBe(10)
  })
})

describe('templates', () => {
  it('every template splits into sections, and its guidance blocks sending until replaced', () => {
    for (const t of TEMPLATES) {
      const sections = sectionize(t.markdown)
      expect(sections.length, t.id).toBeGreaterThan(0)
      if (t.id !== 'blank') expect(unfilledSections(sections).length, t.id).toBeGreaterThan(0)
      if (t.id !== 'blank') expect(unfilledHeadings(t.markdown).length, t.id).toBeGreaterThan(0)
    }
    const filled = TEMPLATES.find((t) => t.id === 'sop')!.markdown.replaceAll(TEMPLATE_HINT, 'Done:')
    expect(unfilledSections(sectionize(filled))).toEqual([])
  })

  it('the editor outline ignores headings inside code blocks', () => {
    const o = outline('Intro text\n\n## 1. Purpose\n\nWhy.\n\n```\n## not a heading\n```\n\n### 1.1 Scope\n\nWho.')
    expect(o.map((s) => s.heading)).toEqual(['Introduction', '1. Purpose', '1.1 Scope'])
    expect(o[2]!.level).toBe(3)
  })
})

describe('control report CSV', () => {
  it('quotes cells and neutralises formulas', () => {
    expect(csvCell('OPS-001')).toBe('"OPS-001"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvCell('+1')).toBe('"\'+1"')
    expect(csvCell('-2')).toBe('"\'-2"')
    expect(csvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"')
    expect(csvCell(null)).toBe('""')
    expect(csvCell(3)).toBe('"3"')
  })
})

describe('Word import (mammoth HTML → Markdown)', () => {
  it('parses entities and nesting', () => {
    const [p] = parseHtml('<p>Fish &amp; chips &#8212; <strong>now</strong></p>')
    expect(p).toMatchObject({ type: 'el', tag: 'p' })
  })

  it('uses a single leading Heading 1 as the title and Heading 2 as sections', () => {
    const r = htmlToMarkdown('<h1>Refund policy</h1><h2>1. Purpose</h2><p>Why we <strong>refund</strong>.</p><h3>1.1 Scope</h3><p>All <em>customers</em>.</p>')
    expect(r.title).toBe('Refund policy')
    expect(r.markdown).toBe('## 1. Purpose\n\nWhy we **refund**.\n\n### 1.1 Scope\n\nAll _customers_.\n')
  })

  it('treats several Heading 1s as sections', () => {
    const r = htmlToMarkdown('<h1>Purpose</h1><p>a</p><h1>Procedure</h1><h2>Steps</h2><p>b</p>')
    expect(r.title).toBeNull()
    expect(r.markdown).toBe('## Purpose\n\na\n\n## Procedure\n\n### Steps\n\nb\n')
  })

  it('converts lists, nested lists, tables and safe links', () => {
    const r = htmlToMarkdown([
      '<ol><li>Check the order</li><li>Refund<ul><li><p>Card</p></li><li>Store credit</li></ul></li></ol>',
      '<table><tr><td><p>Amount</p></td><td>Approver</td></tr><tr><td>Over $500</td><td>Manager | lead</td></tr></table>',
      '<p><a href="https://example.com/policy">the policy</a> and <a href="javascript:alert(1)">this</a></p>',
    ].join(''))
    expect(r.markdown).toContain('1. Check the order\n2. Refund\n  - Card\n  - Store credit')
    expect(r.markdown).toContain('| Amount | Approver |\n| --- | --- |\n| Over $500 | Manager \\| lead |')
    expect(r.markdown).toContain('[the policy](https://example.com/policy) and this')
    expect(r.markdown).not.toContain('javascript')
  })

  it('escapes text that would turn into Markdown, and reports images', () => {
    const r = htmlToMarkdown('<p>1. Not a list *really*</p><p><img src="x.png"></p>')
    expect(r.markdown).toBe('1\\. Not a list \\*really\\*\n')
    expect(r.warnings[0]).toMatch(/1 image/)
  })

  it('keeps spaces outside emphasis marks', () => {
    expect(htmlToMarkdown('<p>Do <strong>not </strong>wait</p>').markdown).toBe('Do **not** wait\n')
  })
})

describe('PDF import (text lines → Markdown)', () => {
  const line = (text: string, size = 11, top = 0, page = 1, bold = false): PdfLine => ({ text, size, top, page, bold })

  it('finds the title, headings, lists and paragraphs', () => {
    let y = 60
    const next = (gap = 14) => (y += gap)
    const lines: PdfLine[] = [
      line('Expense reimbursement', 22, y),
      line('1. Purpose', 15, next(30)),
      line('Employees are reimbursed for approved business', 11, next(20)),
      line('expenses within 30 days.', 11, next()),
      line('2. Procedure', 15, next(30)),
      line('• Submit receipts in the expense tool', 11, next(20)),
      line('• Your manager approves within five work-', 11, next()),
      line('ing days', 11, next()),
      line('Finance pays on the next payroll run.', 11, next(28)),
    ]
    const r = pdfLinesToMarkdown(lines)
    expect(r.title).toBe('Expense reimbursement')
    expect(r.markdown).toBe([
      '## 1. Purpose',
      'Employees are reimbursed for approved business expenses within 30 days.',
      '## 2. Procedure',
      '- Submit receipts in the expense tool\n- Your manager approves within five working days',
      'Finance pays on the next payroll run.',
    ].join('\n\n') + '\n')
  })

  it('drops page numbers and running headers', () => {
    const lines: PdfLine[] = []
    for (let p = 1; p <= 3; p++) lines.push(line('Acme Co. · Confidential', 9, 20, p), line(`Body text on page ${p}.`, 11, 100, p), line(`Page ${p} of 3`, 9, 760, p))
    const r = pdfLinesToMarkdown(lines)
    expect(r.markdown).not.toMatch(/Confidential|Page \d/)
    expect(r.markdown).toContain('Body text on page 2.')
  })

  it('treats short bold body-size lines as subheadings', () => {
    const r = pdfLinesToMarkdown([line('Body text that is long enough to be the body size here.', 11, 100), line('Approvals', 11, 130, 1, true), line('Managers approve.', 11, 150)])
    expect(r.markdown).toContain('## Approvals')
  })
})

describe('Markdown import', () => {
  it('uses one leading # heading as the title', () => {
    expect(fromMarkdown('# Refunds\n\n## 1. Purpose\n\nText')).toEqual({ title: 'Refunds', markdown: '## 1. Purpose\n\nText' })
    expect(fromMarkdown('# A\n\ntext\n\n# B\n\nmore').title).toBeNull()
    expect(fromMarkdown('﻿## Only sections\r\n\r\nText').markdown).toBe('## Only sections\n\nText')
  })
})

describe('controlled copies', () => {
  const copy: ControlledCopy = {
    org: 'Acme Co.', number: 'SUP-001', title: 'Customer Refund Policy', type: 'Policy', department: 'Support', owner: 'Linda Park',
    versionLabel: '2026-12-09', effectiveOn: '2026-12-09', standing: 'In force',
    signatures: [{ name: 'Sarah Kim', meaning: 'Reviewed', at: '2026-12-08T10:00:00Z', step: 'Support lead' }, { name: 'Linda Park', meaning: 'Approved', at: '2026-12-09T10:00:00Z', step: 'Owner' }],
    nextReview: '2027-12-09', history: [{ label: '2026-12-09', effectiveOn: '2026-12-09', summary: 'Refunds over $500 need a manager', signatures: 'Linda Park (Approved)' }],
    printedAt: '2026-12-09T12:00:00Z', printedBy: 'Alex Morgan', url: 'https://example.com/library/x',
    markdown: [
      '## 1. Purpose', 'Refunds keep customers whole — fast. “Quotes” and café are fine; 日本 is not in WinAnsi.',
      '## 2. Limits', '| Amount | Approver |\n| --- | --- |\n| Up to $500 | Agent |\n| Over $500 | Manager |',
      '- [x] Check the order\n- [ ] Refund it', '> [!WARNING]\n> Never refund to a different card.',
      ...Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} with enough words to wrap across the page width and push the text onto a second page eventually.`),
    ].join('\n\n'),
  }

  it('parses the Markdown into blocks', () => {
    const kinds = parseDocument(copy.markdown).map((b) => b.kind)
    expect(kinds).toContain('heading')
    expect(kinds).toContain('table')
    expect(kinds).toContain('list')
    expect(kinds).toContain('quote')
  })

  it('builds a Word file', async () => {
    const buf = await toDocx(copy)
    expect(buf.subarray(0, 2).toString()).toBe('PK')
    expect(buf.length).toBeGreaterThan(5000)
  })

  it('builds a multi-page PDF with standard fonts, whatever the characters', async () => {
    const bytes = await toPdf(copy)
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBeGreaterThan(1)
    expect(pdf.getTitle()).toContain('SUP-001')
  })

  it('writes Markdown with the control block and the uncontrolled notice', () => {
    const md = toMarkdown(copy)
    expect(md).toContain('SUP-001')
    expect(md).toContain('Linda Park')
    expect(md).toContain(UNCONTROLLED)
    expect(md).toContain('## 1. Purpose')
  })
})

describe('uniqueCode', () => {
  it('suggests the usual code when it’s free', () => {
    expect(uniqueCode('Customer Support', ['OPS'])).toBe('CS')
  })
  it('adds a number when the code is taken, in any case', () => {
    expect(uniqueCode('Operations', ['OPE', 'ope2'])).toBe('OPE3')
    expect(uniqueCode('Customer Success Team Hub', ['CSTH'])).toBe('CSTH2')
  })
  it('turns a one-letter suggestion into a valid code', () => {
    expect(uniqueCode('X', [])).toBe('X2')
  })
  it('suggests nothing for a name with no letters or digits', () => {
    expect(uniqueCode('—', [])).toBe('')
  })
})
