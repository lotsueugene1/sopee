import type { Database } from '#shared/types/db'

export type FoundMessage = Database['public']['Functions']['search_messages']['Returns'][number]

/**
 * Kept Slack messages and meeting lines matching what's typed, by their words, searched by the
 * database as the reader. A null query asks nothing; failures are quiet.
 */
export function useMessageSearch(query: MaybeRefOrGetter<string | null>, limit: number) {
  const sopee = useSopee()
  const found = ref<FoundMessage[]>([])
  let timer: ReturnType<typeof setTimeout> | undefined
  let asked = 0

  async function search() {
    const q = toValue(query)
    const orgId = sopee.orgId.value
    const n = ++asked
    if (!q || !orgId) {
      found.value = []
      return
    }
    const { data, error } = await (await backend()).rpc('search_messages', { p_org: orgId, p_query: q, p_embedding: null as unknown as string, p_limit: limit })
    if (n === asked) found.value = error ? [] : data ?? []
  }

  watch([() => toValue(query), sopee.orgId], () => {
    clearTimeout(timer)
    if (!toValue(query)) void search()
    else timer = setTimeout(search, 250)
  }, { immediate: true })
  onBeforeUnmount(() => clearTimeout(timer))
  return { found }
}
