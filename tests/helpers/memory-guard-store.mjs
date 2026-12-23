/** In-memory replacement for the Firestore attempt counters. */
export function createMemoryGuardStore() {
  const counters = new Map()
  return {
    counters,
    read: async (id) => counters.get(id) || null,
    bump: async (id, windowMs, now) => {
      const prior = counters.get(id)
      const next = prior && prior.resetAt > now
        ? { count: prior.count + 1, resetAt: prior.resetAt }
        : { count: 1, resetAt: now + windowMs }
      counters.set(id, next)
      return next
    },
    clear: async (id) => { counters.delete(id) },
  }
}
