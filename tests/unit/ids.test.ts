import { describe, expect, it } from 'vitest'
import { isUuid } from '#shared/utils/ids'

describe('isUuid', () => {
  it('accepts a record ID as Postgres makes them, in either case', () => {
    expect(isUuid('c1cb1484-3cdd-4e50-9b72-d31fce11dc8e')).toBe(true)
    expect(isUuid('C1CB1484-3CDD-4E50-9B72-D31FCE11DC8E')).toBe(true)
  })

  it('refuses anything else before it can reach the database', () => {
    for (const value of ['-'.repeat(36), 'c1cb14843cdd4e509b72d31fce11dc8e0000', 'c1cb1484-3cdd-4e50-9b72-d31fce11dc8e ', 'not-a-workspace-id', '', null, undefined, 42, {}]) {
      expect(isUuid(value), String(value)).toBe(false)
    }
  })
})
