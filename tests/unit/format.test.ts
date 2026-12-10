import { describe, expect, it } from 'vitest'
import { dayLabel } from '../../app/utils/format'

describe('dayLabel', () => {
  const now = Date.parse('2026-12-09T15:00:00Z')

  it('names today and yesterday', () => {
    expect(dayLabel('2026-12-09T01:00:00Z', now)).toBe('Today')
    expect(dayLabel('2026-12-08T23:59:00Z', now)).toBe('Yesterday')
  })

  it('uses a short weekday date, adding the year only for other years', () => {
    expect(dayLabel('2026-12-01T12:00:00Z', now)).toBe('Tue, Dec 1')
    expect(dayLabel('2025-12-01T12:00:00Z', now)).toBe('Mon, Dec 1, 2025')
  })

  it('decides the day in the given time zone', () => {
    // 03:00 UTC on the 9th is still the 8th in Los Angeles
    expect(dayLabel('2026-12-09T03:00:00Z', now, 'America/Los_Angeles')).toBe('Yesterday')
  })
})
