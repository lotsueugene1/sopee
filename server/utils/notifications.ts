/*
 * Notifications are written by the database as the work happens. A change the server saves with its
 * own access doesn't say who asked for it, so the database tells everyone it concerns, the person
 * who did it included. Call this before saving such a change; what it returns takes back what the
 * change told them about their own action. One they had already, from earlier, stays.
 */
export async function ownNotice(userId: string, dedupeKeys: string | string[]): Promise<{ takeBack: () => Promise<void> }> {
  const keys = [...new Set(Array.isArray(dedupeKeys) ? dedupeKeys : [dedupeKeys])]
  if (!keys.length) return { takeBack: async () => {} }
  const db = admin()
  const { data: earlier } = await db.from('notification').select('dedupe_key').eq('user_id', userId).in('dedupe_key', keys)
  const fresh = keys.filter((k) => !(earlier ?? []).some((e) => e.dedupe_key === k))
  return {
    takeBack: async () => {
      if (!fresh.length) return
      const { error } = await db.from('notification').delete().eq('user_id', userId).in('dedupe_key', fresh)
      if (error) console.warn('[notifications] could not take back an own notice', error.code, error.message)
    },
  }
}
