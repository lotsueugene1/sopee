import { describe, expect, it } from 'vitest'
import { sectionize, sectionSearchText } from '~~/server/services/documents/sectionize'

const SOP = `# Customer Refund Policy

This policy applies to all retail orders.

## 3.1 Scope

Applies to purchases made online and in store.

## 3.2 Refund eligibility

Customers are eligible for a refund under the conditions outlined in this policy.

Customers may request a refund within 30 days.

- Items must be unused
- Proof of purchase is required

## Contacts

Email support@example.com.
`

describe('sectionize', () => {
  const sections = sectionize(SOP)

  it('creates one section per heading, in order', () => {
    expect(sections.map((s) => s.heading)).toEqual([
      'Customer Refund Policy',
      'Scope',
      'Refund eligibility',
      'Contacts',
    ])
    expect(sections.map((s) => s.ordinal)).toEqual([0, 1, 2, 3])
  })

  it('keeps a number written in the heading', () => {
    const eligibility = sections.find((s) => s.heading === 'Refund eligibility')!
    expect(eligibility.number).toBe('3.2')
  })

  it('derives a number from the outline when the heading has none', () => {
    expect(sections.find((s) => s.heading === 'Contacts')!.number).toBe('1.3')
  })

  it('keeps paragraphs and lists in the body, and only the section\'s own content', () => {
    const eligibility = sections.find((s) => s.heading === 'Refund eligibility')!
    expect(eligibility.body).toContain('within 30 days')
    expect(eligibility.body).toContain('- Items must be unused')
    expect(eligibility.body).not.toContain('support@example.com')
  })

  it('puts text before the first heading in an Introduction section', () => {
    const out = sectionize('Read this first.\n\n## Steps\n\nDo the thing.')
    expect(out[0]).toMatchObject({ ordinal: 0, heading: 'Introduction', body: 'Read this first.' })
    expect(out[1]).toMatchObject({ ordinal: 1, heading: 'Steps' })
  })

  it('returns nothing for an empty document', () => {
    expect(sectionize('')).toEqual([])
  })

  it('builds search text that carries the document and section path', () => {
    const text = sectionSearchText({ number: '3.2', heading: 'Refund eligibility', body: 'Body.' }, 'Refund Policy')
    expect(text.startsWith('Refund Policy > 3.2 Refund eligibility')).toBe(true)
  })
})
