import { describe, expect, it } from 'vitest'
import { READ_PAGE, readAll } from '../../shared/utils/read-all'

/** A table of `size` rows answering as the Data API does: at most READ_PAGE rows a request */
function table(size: number, failAt?: number) {
  const asked: [number, number][] = []
  const read = async (from: number, to: number) => {
    asked.push([from, to])
    if (failAt !== undefined && from >= failAt) return { data: null, error: { message: 'Service unavailable' } }
    const end = Math.min(size, to + 1, from + READ_PAGE)
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null }
  }
  return { asked, read }
}

describe('readAll', () => {
  it('reads every row, a page of 1,000 at a time, until a page comes back short', async () => {
    const t = table(2005)
    const { data, error } = await readAll(t.read)
    expect(error).toBeNull()
    expect(data).toHaveLength(2005)
    expect(data!.at(-1)).toBe(2004)
    expect(t.asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('asks once more when the last page is exactly full, and once for an empty list', async () => {
    const full = table(1000)
    expect((await readAll(full.read)).data).toHaveLength(1000)
    expect(full.asked).toEqual([[0, 999], [1000, 1999]])
    const empty = table(0)
    expect(await readAll(empty.read)).toEqual({ data: [], error: null })
    expect(empty.asked).toEqual([[0, 999]])
  })

  it('gives the error, not the rows read before it, when a page fails', async () => {
    const t = table(3000, 1000)
    expect(await readAll(t.read)).toEqual({ data: null, error: { message: 'Service unavailable' } })
  })
})
