import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hashToken } from '../../src/auth/tokens.js';
import { SESSION_TTL_MS, createSessionService } from '../../src/auth/sessions.js';

function memoryRepo() {
  const rows = new Map();
  return {
    async insert(session) {
      rows.set(session.tokenHash, { ...session });
    },
    async findByTokenHash(tokenHash) {
      return rows.get(tokenHash) ?? null;
    },
    async removeByTokenHash(tokenHash) {
      rows.delete(tokenHash);
    },
    async update(tokenHash, patch) {
      const row = rows.get(tokenHash);
      if (row) Object.assign(row, patch);
    },
    async deleteAllForUser(userId, { exceptTokenHash } = {}) {
      for (const [hash, row] of rows) {
        if (row.userId === userId && hash !== exceptTokenHash) rows.delete(hash);
      }
    },
    async ensureIndexes() {},
    rows,
  };
}

function setup({ ttlMs = SESSION_TTL_MS, start = '2026-11-22T10:00:00.000Z' } = {}) {
  const repo = memoryRepo();
  let now = new Date(start);
  const service = createSessionService({ repo, clock: () => now });
  const advance = (ms) => {
    now = new Date(now.getTime() + ms);
  };
  const date = (iso) => new Date(iso);
  return { repo, service, advance, ttlMs, date };
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('session service', () => {
  it('stores only the hashed token and returns the raw token once', async () => {
    const { repo, service } = setup();

    const { token, expiresAt } = await service.start('user-1', { userAgent: 'test' });

    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(expiresAt.toISOString(), '2026-11-29T10:00:00.000Z');
    assert.equal(repo.rows.size, 1);

    const stored = repo.rows.get(hashToken(token));
    assert.ok(stored);
    assert.equal(stored.tokenHash, hashToken(token));
    assert.equal(Object.values(stored).includes(token), false);
    assert.equal(stored.userId, 'user-1');
    assert.equal(stored.userAgent, 'test');
  });

  it('resolves a live session by token', async () => {
    const { service } = setup();
    const { token } = await service.start('user-1');

    const session = await service.resolve(token);

    assert.equal(session.userId, 'user-1');
  });

  it('returns null for unknown or empty tokens', async () => {
    const { service } = setup();
    await service.start('user-1');

    assert.equal(await service.resolve('nope'), null);
    assert.equal(await service.resolve(''), null);
    assert.equal(await service.resolve(undefined), null);
  });

  it('expires sessions after the TTL and deletes them', async () => {
    const { repo, service, advance } = setup();
    const { token } = await service.start('user-1');

    advance(6 * DAY);
    assert.equal(repo.rows.size, 1, 'session still exists before the TTL');

    advance(2 * DAY); // 8 days total, TTL is 7 and nothing renewed it
    assert.equal(await service.resolve(token), null);
    assert.equal(repo.rows.size, 0);
  });

  it('extends the expiry once less than half the TTL remains', async () => {
    const { repo, service, advance } = setup();
    const { token } = await service.start('user-1');
    const hash = hashToken(token);

    advance(DAY);
    await service.resolve(token);
    assert.equal(repo.rows.get(hash).expiresAt.toISOString(), '2026-11-29T10:00:00.000Z');

    advance(3 * DAY); // 4 days in: 3 days left < 3.5 days
    await service.resolve(token);
    const renewed = repo.rows.get(hash).expiresAt;
    assert.ok(renewed > new Date('2026-11-29T10:00:00.000Z'));
    assert.equal(renewed.toISOString(), '2026-12-03T10:00:00.000Z');
  });

  it('throttles lastSeenAt writes', async () => {
    const { repo, service, advance } = setup();
    const { token } = await service.start('user-1');
    const hash = hashToken(token);

    advance(60 * 1000);
    await service.resolve(token);
    assert.equal(repo.rows.get(hash).lastSeenAt.toISOString(), '2026-11-22T10:00:00.000Z');

    advance(6 * 60 * 1000);
    await service.resolve(token);
    assert.equal(repo.rows.get(hash).lastSeenAt.toISOString(), '2026-11-22T10:07:00.000Z');
  });

  it('revokes a single session by token', async () => {
    const { repo, service } = setup();
    const { token } = await service.start('user-1');

    await service.revoke(token);

    assert.equal(repo.rows.size, 0);
    assert.equal(await service.resolve(token), null);
  });

  it('revokes every session of a user but keeps the current one', async () => {
    const { repo, service } = setup();
    const first = await service.start('user-1');
    const second = await service.start('user-1');
    const other = await service.start('user-2');

    await service.revokeAll('user-1', { exceptToken: second.token });

    assert.equal(await service.resolve(first.token), null);
    assert.ok(await service.resolve(second.token));
    assert.ok(await service.resolve(other.token));
    assert.equal(repo.rows.size, 2);
  });
});
