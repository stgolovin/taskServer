import type { ObjectId } from 'mongodb';
import type { SessionDoc, SessionPatch, SessionRecord } from '../types.ts';
import { generateToken, hashToken } from './tokens.ts';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/** The repository surface this service needs; see `repos/sessions.ts`. */
export interface SessionRepo {
  insert(session: SessionDoc): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  removeByTokenHash(tokenHash: string): Promise<void>;
  update(tokenHash: string, patch: SessionPatch): Promise<void>;
  deleteAllForUser(userId: ObjectId, options?: { exceptTokenHash?: string }): Promise<void>;
}

export interface SessionServiceOptions {
  repo: SessionRepo;
  clock?: () => Date;
  ttlMs?: number;
  touchIntervalMs?: number;
}

/**
 * Session lifecycle on top of a tiny repository interface.
 * The clock is injected so expiry and sliding renewal are deterministic in tests.
 */
export function createSessionService({
  repo,
  clock = () => new Date(),
  ttlMs = SESSION_TTL_MS,
  touchIntervalMs = TOUCH_INTERVAL_MS,
}: SessionServiceOptions) {
  const renewBelowMs = ttlMs / 2;

  return {
    ttlMs,

    async start(userId: ObjectId, { userAgent = null }: { userAgent?: string | null } = {}) {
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

    async resolve(token: unknown): Promise<SessionRecord | null> {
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

      const patch: SessionPatch = {};
      if (expiresMs - nowMs < renewBelowMs) patch.expiresAt = new Date(nowMs + ttlMs);
      if (nowMs - new Date(session.lastSeenAt).getTime() >= touchIntervalMs) patch.lastSeenAt = now;

      if (Object.keys(patch).length > 0) await repo.update(tokenHash, patch);
      return { ...session, ...patch };
    },

    async revoke(token: unknown) {
      if (typeof token !== 'string' || token.length === 0) return;
      await repo.removeByTokenHash(hashToken(token));
    },

    async revokeAll(userId: ObjectId, { exceptToken }: { exceptToken?: string } = {}) {
      await repo.deleteAllForUser(userId, {
        exceptTokenHash: exceptToken ? hashToken(exceptToken) : undefined,
      });
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
