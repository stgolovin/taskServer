import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EMPTY_STATS, toProfileView, toSelfProfileView } from '../../src/lib/profile.js';

const user = {
  _id: '6b0291ee73b4f129b018ab15',
  username: 'alice',
  role: 'user',
  status: 'active',
  timezone: 'UTC',
  createdAt: new Date('2026-11-01T00:00:00.000Z'),
  lastLoginAt: null,
};

describe('profile views', () => {
  it('falls back to empty statistics', () => {
    assert.equal(toProfileView(user, null).stats, EMPTY_STATS);
    assert.equal(toSelfProfileView(user, undefined).stats, EMPTY_STATS);
  });

  it('keeps flat and self envelopes', () => {
    const stats = { totalTasks: 1 };
    assert.equal(toProfileView(user, stats).username, 'alice');
    assert.equal(toProfileView(user, stats).stats, stats);
    assert.deepEqual(Object.keys(toSelfProfileView(user, stats)).sort(), ['stats', 'user']);
  });
});
