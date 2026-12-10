import type { PickerOption } from '~/components/ui/Picker.vue'

/*
 * The filtering behind useListFilters, without the page: which items pass, and each choice's
 * count. Kept apart so it can be tested on its own.
 */
export interface Facet<T> {
  /** Also its name in the link, so not one a page uses already (filter, view, focus) */
  key: string
  label: string
  /** The values an item has: one (its source) or several (the teams it affects) */
  values?: (item: T) => (string | null | undefined)[]
  /** Does the item match this choice? For choices that aren't values, like dates. Defaults to having the value */
  test?: (item: T, value: string) => boolean
  /** Fixed choices, in this order (statuses, date ranges); otherwise the values found, most used first */
  choices?: { value: string; label: string; hint?: string }[]
  /** Keep fixed choices that nothing has (a platform with no meetings yet) */
  keepEmpty?: boolean
  /** How a found value is shown: its label, and a hint or initials */
  describe?: (value: string) => Omit<PickerOption, 'value' | 'count'>
  /** One choice at a time (date ranges) */
  single?: boolean
}

export interface FilterFacet { key: string; label: string; options: PickerOption[]; single: boolean }

/**
 * Items pass when, for every facet with choices, they match at least one of its choices. Each
 * choice's count is how many items it would show with the other facets as they are.
 */
export function filterList<T>(items: T[], facets: Facet<T>[], chosen: Record<string, string[]>): { results: T[]; facets: FilterFacet[] } {
  const has = (f: Facet<T>, item: T, value: string) => (f.test ? f.test(item, value) : (f.values?.(item) ?? []).includes(value))
  const passes = (item: T, except?: string) => facets.every((f) => f.key === except || !chosen[f.key]?.length || chosen[f.key]!.some((v) => has(f, item, v)))

  const options = facets.map((f) => {
    const picked = chosen[f.key] ?? []
    const pool = items.filter((item) => passes(item, f.key))
    const count = (v: string) => pool.filter((item) => has(f, item, v)).length
    let opts: PickerOption[]
    if (f.choices) {
      opts = f.choices
        .filter((c) => f.keepEmpty || picked.includes(c.value) || items.some((item) => has(f, item, c.value)))
        .map((c) => ({ ...c, count: count(c.value) }))
    } else {
      const found = new Set<string>()
      for (const item of items) for (const v of f.values?.(item) ?? []) if (v) found.add(v)
      for (const v of picked) found.add(v)
      opts = [...found]
        .map((v) => ({ value: v, label: v, ...f.describe?.(v), count: count(v) }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    }
    return { key: f.key, label: f.label, options: opts, single: !!f.single }
  })
  return { results: items.filter((item) => passes(item)), facets: options }
}

// ── facets several lists use ─────────────────────────────────────────────────────────────────
const DAY = 86_400_000
const RANGES = [
  { value: 'today', label: 'Today', days: 1 },
  { value: '7d', label: 'Last 7 days', days: 7 },
  { value: '30d', label: 'Last 30 days', days: 30 },
  { value: '90d', label: 'Last 90 days', days: 90 },
]
/** When something happened: today, or the last 7, 30 or 90 days */
export function dateFacet<T>(key: string, label: string, at: (item: T) => string | null | undefined, now = () => Date.now()): Facet<T> {
  return {
    key, label, single: true, keepEmpty: true,
    choices: RANGES.map(({ value, label }) => ({ value, label })),
    test: (item, value) => {
      const when = at(item)
      const range = RANGES.find((r) => r.value === value)
      if (!when || !range) return false
      const start = value === 'today' ? new Date(new Date(now()).setHours(0, 0, 0, 0)).getTime() : now() - range.days * DAY
      return new Date(when).getTime() >= start
    },
  }
}

/** A person, shown with their initials */
export function personFacet<T>(key: string, label: string, people: (item: T) => ({ id: string; name: string; initials?: string } | null | undefined)[]): Facet<T> {
  const known = new Map<string, { name: string; initials?: string }>()
  return {
    key, label,
    values: (item) => people(item).map((p) => {
      if (!p) return null
      known.set(p.id, p)
      return p.id
    }),
    describe: (id) => ({ label: known.get(id)?.name ?? 'Someone who left', initials: known.get(id)?.initials }),
  }
}
