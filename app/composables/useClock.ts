import { calendarDay, clockTime, dayLabel, shortDate, timeAgo, todayIn } from '~/utils/format'

const TZ_COOKIE = 'sopee_tz'

function validZone(zone: string | null | undefined): string {
  if (!zone) return 'UTC'
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return zone
  } catch {
    return 'UTC'
  }
}

/** Wall-clock time shared by server and client; the clock plugin ticks it after hydration. */
export function useNow() {
  return useState('now', () => Date.now())
}

/**
 * The zone every date renders in. The server uses the visitor's cookie (UTC on a first visit)
 * and hydrates the same value, so markup matches; the clock plugin then switches to the
 * browser's zone and stores it for the next server render.
 */
export function useTimeZone() {
  const cookie = useCookie<string | null>(TZ_COOKIE, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
  return useState('tz', () => validZone(cookie.value))
}

export function useFormat() {
  const now = useNow()
  const tz = useTimeZone()
  return {
    timeAgo: (iso: string) => timeAgo(iso, now.value, tz.value),
    clockTime: (iso: string) => clockTime(iso, tz.value),
    shortDate: (iso: string) => shortDate(iso, tz.value),
    dayLabel: (iso: string) => dayLabel(iso, now.value, tz.value),
    calendarDay: (day: string) => calendarDay(day, now.value, tz.value),
    today: () => todayIn(now.value, tz.value),
    hour: () => Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: tz.value }).format(now.value)),
    now,
  }
}

export function syncLocalTimeZone() {
  const tz = useTimeZone()
  const cookie = useCookie<string | null>(TZ_COOKIE, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
  const local = validZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
  if (tz.value !== local) tz.value = local
  if (cookie.value !== local) cookie.value = local
}
