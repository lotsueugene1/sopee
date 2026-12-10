import { describe, expect, it } from 'vitest'
import { dateFacet, filterList, personFacet, type Facet } from '~~/app/utils/list-filters'

interface Item { id: string; source: string; teams: string[]; status: string; by?: { id: string; name: string; initials?: string }; at?: string }

const NOW = new Date('2026-12-09T15:00:00').getTime()
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString()

const items: Item[] = [
  { id: 'a', source: 'slack', teams: ['Finance'], status: 'pending', by: { id: 'u1', name: 'Priya Shah', initials: 'PS' }, at: daysAgo(0.1) },
  { id: 'b', source: 'slack', teams: ['Finance', 'Legal'], status: 'approved', by: { id: 'u2', name: 'Tom Ade', initials: 'TA' }, at: daysAgo(3) },
  { id: 'c', source: 'teams', teams: ['Legal'], status: 'pending', by: { id: 'u1', name: 'Priya Shah', initials: 'PS' }, at: daysAgo(20) },
  { id: 'd', source: 'zoom', teams: [], status: 'rejected', at: daysAgo(60) },
  { id: 'e', source: 'teams', teams: ['Engineering'], status: 'pending', at: daysAgo(200) },
]

const facets: Facet<Item>[] = [
  { key: 'source', label: 'Source', values: (i) => [i.source] },
  { key: 'team', label: 'Team', values: (i) => i.teams },
  {
    key: 'status', label: 'Status', values: (i) => [i.status],
    choices: [
      { value: 'pending', label: 'Pending review' },
      { value: 'approved', label: 'Approved' },
      { value: 'published', label: 'Published' },
      { value: 'rejected', label: 'Rejected' },
    ],
  },
  personFacet<Item>('by', 'Decided by', (i) => [i.by]),
  dateFacet<Item>('when', 'Detected', (i) => i.at, () => NOW),
]

const ids = (list: Item[]) => list.map((i) => i.id)
const facet = (out: ReturnType<typeof filterList<Item>>, key: string) => out.facets.find((f) => f.key === key)!
const counts = (out: ReturnType<typeof filterList<Item>>, key: string) => Object.fromEntries(facet(out, key).options.map((o) => [o.value, o.count]))

describe('filterList', () => {
  it('shows everything when nothing is chosen', () => {
    expect(ids(filterList(items, facets, {}).results)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('treats empty choices as no filter', () => {
    expect(ids(filterList(items, facets, { source: [], team: [] }).results)).toHaveLength(5)
  })

  it('matches any choice within one facet', () => {
    expect(ids(filterList(items, facets, { source: ['slack', 'zoom'] }).results)).toEqual(['a', 'b', 'd'])
  })

  it('needs every facet to match', () => {
    expect(ids(filterList(items, facets, { source: ['slack', 'teams'], status: ['pending'] }).results)).toEqual(['a', 'c', 'e'])
    expect(ids(filterList(items, facets, { source: ['slack'], team: ['Legal'] }).results)).toEqual(['b'])
  })

  it('matches items with several values on any of them', () => {
    expect(ids(filterList(items, facets, { team: ['Legal'] }).results)).toEqual(['b', 'c'])
  })

  it('shows nothing when no item matches', () => {
    expect(filterList(items, facets, { source: ['zoom'], status: ['pending'] }).results).toEqual([])
  })

  it('counts each choice against the other facets, not its own', () => {
    const out = filterList(items, facets, { source: ['slack'], status: ['pending'] })
    // Source counts ignore the source choice but keep "pending": a, c, e
    expect(counts(out, 'source')).toEqual({ teams: 2, slack: 1, zoom: 0 })
    // Status counts ignore the status choice but keep "slack": a, b
    expect(counts(out, 'status')).toEqual({ pending: 1, approved: 1, rejected: 0 })
  })

  it('orders found values by how often they appear, then by name', () => {
    const out = filterList(items, facets, {})
    expect(facet(out, 'source').options.map((o) => o.value)).toEqual(['slack', 'teams', 'zoom'])
    expect(facet(out, 'team').options.map((o) => o.value)).toEqual(['Finance', 'Legal', 'Engineering'])
  })

  it('drops fixed choices nothing has, unless asked to keep them', () => {
    const out = filterList(items, facets, {})
    expect(facet(out, 'status').options.map((o) => o.value)).toEqual(['pending', 'approved', 'rejected'])
    const kept = filterList(items, [{ ...facets[2]!, keepEmpty: true }], {})
    expect(kept.facets[0]!.options.map((o) => o.value)).toEqual(['pending', 'approved', 'published', 'rejected'])
  })

  it('keeps a chosen value on the list even when nothing has it', () => {
    const out = filterList(items, facets, { status: ['published'], source: ['webex'] })
    expect(out.results).toEqual([])
    expect(counts(out, 'status').published).toBe(0)
    expect(counts(out, 'source').webex).toBe(0)
  })

  it('ignores empty values', () => {
    const out = filterList([{ ...items[0]!, teams: ['', 'Finance'] }], facets, {})
    expect(facet(out, 'team').options.map((o) => o.value)).toEqual(['Finance'])
  })

  it('reports which facets take one choice', () => {
    const out = filterList(items, facets, {})
    expect(facet(out, 'when').single).toBe(true)
    expect(facet(out, 'source').single).toBe(false)
  })
})

describe('personFacet', () => {
  it('filters by person id and shows names with initials', () => {
    const out = filterList(items, facets, { by: ['u1'] })
    expect(ids(out.results)).toEqual(['a', 'c'])
    expect(facet(out, 'by').options).toEqual([
      { value: 'u1', label: 'Priya Shah', initials: 'PS', count: 2 },
      { value: 'u2', label: 'Tom Ade', initials: 'TA', count: 1 },
    ])
  })

  it('names someone who is no longer on any item', () => {
    const out = filterList(items, facets, { by: ['u9'] })
    expect(out.results).toEqual([])
    expect(facet(out, 'by').options.find((o) => o.value === 'u9')).toMatchObject({ label: 'Someone who left', count: 0 })
  })
})

describe('dateFacet', () => {
  const when = (value: string) => ids(filterList(items, facets, { when: [value] }).results)

  it('keeps every range, even empty ones', () => {
    expect(facet(filterList([], facets, {}), 'when').options.map((o) => o.value)).toEqual(['today', '7d', '30d', '90d'])
  })

  it('filters by how long ago', () => {
    expect(when('today')).toEqual(['a'])
    expect(when('7d')).toEqual(['a', 'b'])
    expect(when('30d')).toEqual(['a', 'b', 'c'])
    expect(when('90d')).toEqual(['a', 'b', 'c', 'd'])
  })

  it('starts "today" at midnight, not 24 hours ago', () => {
    const lateLastNight = new Date(new Date(NOW).setHours(0, 0, 0, 0) - 60_000).toISOString()
    const out = filterList([{ ...items[0]!, at: lateLastNight }], facets, { when: ['today'] })
    expect(out.results).toEqual([])
  })

  it('leaves out items with no date and unknown ranges', () => {
    const undated = [{ ...items[0]!, at: undefined }]
    expect(filterList(undated, facets, { when: ['90d'] }).results).toEqual([])
    expect(filterList(items, facets, { when: ['1y'] }).results).toEqual([])
  })
})
