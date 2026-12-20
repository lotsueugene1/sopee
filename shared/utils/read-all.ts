/** The most rows the Data API returns a request, whatever is asked for */
export const READ_PAGE = 1000

/**
 * Every row a read finds, a page at a time; otherwise a long list comes back cut short without saying
 * so. `read` must ask for rows `from`..`to` in an order that doesn't change between pages.
 */
export async function readAll<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<{ data: T[] | null; error: unknown }> {
  const rows: T[] = []
  for (let from = 0; ; from += READ_PAGE) {
    const { data, error } = await read(from, from + READ_PAGE - 1)
    if (error) return { data: null, error }
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < READ_PAGE) return { data: rows, error: null }
  }
}
