import { filterList, type Facet } from '~/utils/list-filters'

/*
 * Filters for a list page: "Source is Slack or Teams, and decided by Priya". Each facet is one
 * thing to filter by; choosing several values in a facet means any of them, and facets combine.
 * Choices live in the page's link (?source=slack&source=teams), so a filtered view can be shared,
 * bookmarked or reloaded. The filtering itself is filterList (app/utils/list-filters.ts). Drawn by
 * UiFilters.
 */
export function useListFilters<T>(items: MaybeRefOrGetter<T[]>, facets: MaybeRefOrGetter<Facet<T>[]>) {
  const route = useRoute()
  const router = useRouter()
  const read = (key: string) => ([] as unknown[]).concat(route.query[key] ?? []).filter((v): v is string => typeof v === 'string' && v !== '')

  const chosen = computed<Record<string, string[]>>(() => Object.fromEntries(toValue(facets).map((f) => [f.key, read(f.key)])))
  const active = computed(() => Object.values(chosen.value).filter((v) => v.length).length)
  const list = computed(() => filterList(toValue(items), toValue(facets), chosen.value))

  function set(key: string, values: string[]) {
    router.replace({ query: { ...route.query, [key]: values.length ? values : undefined } })
  }
  function clear() {
    const query = { ...route.query }
    for (const f of toValue(facets)) delete query[f.key]
    router.replace({ query })
  }

  return reactive({ chosen, active, set, clear, results: computed(() => list.value.results), facets: computed(() => list.value.facets) })
}
export type ListFilters = ReturnType<typeof useListFilters>

/**
 * One value kept in the page's link, like which tab a list is on (?view=drafts), so a reload or a
 * shared link shows the same list. The fallback is left out of the link; values not allowed read as it.
 */
export function useQueryValue<T extends string>(key: string, fallback: T, allowed?: readonly T[]) {
  const route = useRoute()
  const router = useRouter()
  return computed<T>({
    get: () => {
      const v = route.query[key]
      return typeof v === 'string' && (!allowed || allowed.includes(v as T)) ? (v as T) : fallback
    },
    set: (v) => { router.replace({ query: { ...route.query, [key]: v === fallback ? undefined : v } }) },
  })
}
