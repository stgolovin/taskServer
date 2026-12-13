import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CACHE_KEY, clearUser, readUser, writeUser } from '../../public/lib/session-cache.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

const user = {
  id: '6b0291ee73b4f129b018ab15',
  username: 'alice',
  timezone: 'Asia/Saigon',
  role: 'user',
  status: 'active',
  notifications: { enabled: true, summaryTime: '08:00' },
};

describe('session cache', () => {
  it('round-trips the safe user fields only', () => {
    const win = { localStorage: memoryStorage() };
    writeUser(win, { ...user, passwordHash: 'secret', createdAt: '2026-01-01' });

    const stored = JSON.parse(win.localStorage.getItem(CACHE_KEY));
    assert.equal(stored.passwordHash, undefined);
    assert.equal(stored.createdAt, undefined);
    assert.deepEqual(readUser(win), user);
  });

  it('ignores corrupted or foreign values', () => {
    for (const raw of ['{bad json', 'null', '[]', '{"id":"u1"}', '{"id":"u1","username":"a","role":42}']) {
      const win = { localStorage: memoryStorage({ [CACHE_KEY]: raw }) };
      assert.equal(readUser(win), null, raw);
    }
  });

  it('normalizes missing optional fields', () => {
    const win = {
      localStorage: memoryStorage({ [CACHE_KEY]: JSON.stringify({ id: 'u1', username: 'alice', role: 'user' }) }),
    };

    assert.deepEqual(readUser(win), {
      id: 'u1',
      username: 'alice',
      timezone: 'UTC',
      role: 'user',
      status: 'active',
      notifications: { enabled: false, summaryTime: '09:00' },
    });
  });

  it('survives storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const win = { localStorage: throwing };

    assert.equal(readUser(win), null);
    assert.doesNotThrow(() => writeUser(win, user));
    assert.doesNotThrow(() => clearUser(win));
  });

  it('clears the cached user', () => {
    const win = { localStorage: memoryStorage() };
    writeUser(win, user);
    clearUser(win);
    assert.equal(readUser(win), null);
  });
});
