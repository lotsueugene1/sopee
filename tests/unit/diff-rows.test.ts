import { describe, expect, it } from 'vitest'
import { diffRows, diffStats, toBlocks } from '#shared/utils/diff-rows'

const BEFORE = `Customers are eligible for a refund under the conditions outlined in this policy.

Customers may request a refund within 30 days.

Refunds are issued to the original method of payment.`

const AFTER = `Customers are eligible for a refund under the conditions outlined in this policy.

Customers may request a refund within 14 days, effective December 1.

Refunds are issued to the original method of payment.`

describe('diffRows', () => {
  it('aligns unchanged paragraphs and pairs the changed one as a modification', () => {
    const rows = diffRows(BEFORE, AFTER)
    expect(rows.map((r) => r.kind)).toEqual(['same', 'mod', 'same'])
  })

  it('marks only the changed words inside a modified paragraph', () => {
    const mod = diffRows(BEFORE, AFTER)[1]!
    const removed = mod.left!.filter((s) => s.changed).map((s) => s.text).join('')
    const added = mod.right!.filter((s) => s.changed).map((s) => s.text).join('')
    expect(removed).toContain('30')
    expect(added).toContain('14')
    expect(added).toContain('December')
    expect(mod.left!.some((s) => !s.changed && s.text.includes('Customers may request'))).toBe(true)
  })

  it('reports pure additions and deletions on one side only', () => {
    const rows = diffRows('Keep.', 'Keep.\n\nNew rule.')
    expect(rows[1]).toEqual({ kind: 'add', left: null, right: [{ text: 'New rule.', changed: true }] })
    const del = diffRows('Keep.\n\nOld rule.', 'Keep.')
    expect(del[1]).toEqual({ kind: 'del', left: [{ text: 'Old rule.', changed: true }], right: null })
  })

  it('treats an identical document as all unchanged', () => {
    expect(diffStats(diffRows(BEFORE, BEFORE))).toEqual({ added: 0, removed: 0, modified: 0 })
  })

  it('counts changes', () => {
    expect(diffStats(diffRows(BEFORE, AFTER))).toEqual({ added: 0, removed: 0, modified: 1 })
  })

  it('normalises soft line breaks inside a paragraph', () => {
    expect(toBlocks('one\ntwo\n\nthree')).toEqual(['one two', 'three'])
  })

  it('keeps list items, checklist items and table rows on their own lines', () => {
    expect(toBlocks('- [ ] One\n- [ ] Two\n  wrapped\n- [ ] Three')).toEqual(['- [ ] One\n- [ ] Two wrapped\n- [ ] Three'])
    expect(toBlocks('1. First\n2. Second')).toEqual(['1. First\n2. Second'])
    expect(toBlocks('| A | B |\n| --- | --- |\n| 1 | 2 |')).toEqual(['| A | B |\n| --- | --- |\n| 1 | 2 |'])
    expect(toBlocks('## Heading\nFirst line of text')).toEqual(['## Heading\nFirst line of text'])
    expect(toBlocks('Intro:\n- a\n- b')).toEqual(['Intro:\n- a\n- b'])
  })

  it('keeps a fenced code block whole, blank lines included', () => {
    expect(toBlocks('Before\n\n```\nline 1\n\n  line 2\n```\n\nAfter')).toEqual(['Before', '```\nline 1\n\n  line 2\n```', 'After'])
  })

  it('marks one changed checklist item, not the whole list', () => {
    const [row] = diffRows('- [ ] W-9 received\n- [ ] Bank confirmed', '- [ ] W-9 received\n- [ ] Bank confirmed by phone')
    expect(row!.kind).toBe('mod')
    expect(row!.right!.filter((s) => s.changed).map((s) => s.text).join('').trim()).toBe('by phone')
  })
})
