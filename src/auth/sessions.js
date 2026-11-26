import { generateToken, hashToken } from './tokens.js';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Session lifecycle on top of a tiny repository interface
 * (`insert`, `findByTokenHash`, `removeByTokenHash`, `update`, `deleteAllForUser`).
 * The clock is injected so expiry and sliding renewal are deterministic in tests.
 */
export function createSessionService({
  repo,
  clock = () => new Date(),
  ttlMs = SESSION_TTL_MS,
  touchIntervalMs = TOUCH_INTERVAL_MS,
}) {
  const renewBelowMs = ttlMs / 2;

  return {
    ttlMs,

    async start(userId, { userAgent = null } = {}) {
      const token = generateToken();
      const now = clock();

      await repo.insert({
        tokenHash: hashToken(token),
        userId,
        userAgent,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + ttlMs),
      });

      return { token, expiresAt: new Date(now.getTime() + ttlMs) };
    },

    async resolve(token) {
      if (typeof token !== 'string' || token.length === 0) return null;

      const tokenHash = hashToken(token);
      const session = await repo.findByTokenHash(tokenHash);
      if (!session) return null;

      const now = clock();
      const nowMs = now.getTime();
      const expiresMs = new Date(session.expiresAt).getTime();

      if (expiresMs <= nowMs) {
        await repo.removeByTokenHash(tokenHash);
        return null;
      }

      const patch = {};
      if (expiresMs - nowMs < renewBelowMs) patch.expiresAt = new Date(nowMs + ttlMs);
      if (nowMs - new Date(session.lastSeenAt).getTime() >= touchIntervalMs) patch.lastSeenAt = now;

      if (Object.keys(patch).length > 0) await repo.update(tokenHash, patch);
      return { ...session, ...patch };
    },

    async revoke(token) {
      if (typeof token !== 'string' || token.length === 0) return;
      await repo.removeByTokenHash(hashToken(token));
    },

    async revokeAll(userId, { exceptToken } = {}) {
      await repo.deleteAllForUser(userId, {
        exceptTokenHash: exceptToken ? hashToken(exceptToken) : undefined,
      });
    },
  };
}
