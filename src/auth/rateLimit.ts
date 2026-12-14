export interface RateLimiterOptions {
  limit?: number;
  windowMs?: number;
  clock?: () => Date;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export type RateLimitGate = { allowed: true; remaining: number } | { allowed: false; retryAfterMs: number };

/**
 * In-memory sliding-window limiter for login attempts.
 * Limitation: per process — a multi-instance deployment needs a shared store.
 */
export function createLoginLimiter({
  limit = 10,
  windowMs = 15 * 60 * 1000,
  clock = () => new Date(),
}: RateLimiterOptions = {}) {
  const buckets = new Map<string, Bucket>();

  function live(key: string): Bucket | null {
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

    check(key: string): RateLimitGate {
      const bucket = live(key);
      if (!bucket || bucket.count < limit) {
        return { allowed: true, remaining: limit - (bucket?.count ?? 0) };
      }
      return { allowed: false, retryAfterMs: bucket.resetAt - clock().getTime() };
    },

    fail(key: string): void {
      const bucket = live(key);
      if (bucket) {
        bucket.count += 1;
      } else {
        buckets.set(key, { count: 1, resetAt: clock().getTime() + windowMs });
      }
    },

    reset(key: string): void {
      buckets.delete(key);
    },
  };
}
