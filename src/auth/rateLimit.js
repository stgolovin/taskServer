/**
 * In-memory sliding-window limiter for login attempts.
 * Limitation: per process — a multi-instance deployment needs a shared store.
 */
export function createLoginLimiter({ limit = 10, windowMs = 15 * 60 * 1000, clock = () => new Date() } = {}) {
  const buckets = new Map();

  function live(key) {
    const bucket = buckets.get(key);
    if (!bucket) return null;
    if (bucket.resetAt <= clock().getTime()) {
      buckets.delete(key);
      return null;
    }
    return bucket;
  }

  return {
    limit,
    windowMs,

    check(key) {
      const bucket = live(key);
      if (!bucket || bucket.count < limit) {
        return { allowed: true, remaining: limit - (bucket?.count ?? 0) };
      }
      return { allowed: false, retryAfterMs: bucket.resetAt - clock().getTime() };
    },

    fail(key) {
      const bucket = live(key);
      if (bucket) {
        bucket.count += 1;
      } else {
        buckets.set(key, { count: 1, resetAt: clock().getTime() + windowMs });
      }
    },

    reset(key) {
      buckets.delete(key);
    },
  };
}
