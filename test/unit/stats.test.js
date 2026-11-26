import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { averagePerDay, computeStatusStreak, computeWeekStreak } from '../../src/stats.js';

describe('statistics', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');

  it('counts closed days ending today', () => {
    const statuses = new Map([
      ['2026-11-22', 'closed'],
      ['2026-11-21', 'closed'],
      ['2026-11-20', 'closed'],
      ['2026-11-19', 'open'],
    ]);

    assert.equal(computeStatusStreak(statuses, '2026-11-22'), 3);
  });

  it('does not break the streak while today is still open', () => {
    const statuses = new Map([
      ['2026-11-22', 'open'],
      ['2026-11-21', 'closed'],
      ['2026-11-20', 'closed'],
    ]);

    assert.equal(computeStatusStreak(statuses, '2026-11-22'), 2);
  });

  it('skips empty days instead of breaking', () => {
    const statuses = new Map([
      ['2026-11-22', 'closed'],
      ['2026-11-21', 'empty'],
      ['2026-11-20', 'closed'],
    ]);

    assert.equal(computeStatusStreak(statuses, '2026-11-22'), 2);
  });

  it('breaks on an open day', () => {
    const statuses = new Map([
      ['2026-11-22', 'closed'],
      ['2026-11-21', 'open'],
      ['2026-11-20', 'closed'],
    ]);

    assert.equal(computeStatusStreak(statuses, '2026-11-22'), 1);
  });

  it('returns zero without closed days', () => {
    assert.equal(computeStatusStreak(new Map(), '2026-11-22'), 0);
    assert.equal(computeStatusStreak(new Map([['2026-11-22', 'empty']]), '2026-11-22'), 0);
  });

  it('counts weekly streaks with open and empty weeks', () => {
    const statuses = new Map([
      ['2026-W47', 'open'],
      ['2026-W46', 'closed'],
      ['2026-W45', 'closed'],
      ['2026-W44', 'closed'],
      ['2026-W43', 'empty'],
    ]);

    assert.equal(computeWeekStreak(statuses, '2026-W47'), 3);

    const broken = new Map([
      ['2026-W47', 'closed'],
      ['2026-W46', 'open'],
      ['2026-W45', 'closed'],
    ]);
    assert.equal(computeWeekStreak(broken, '2026-W47'), 1);
    assert.equal(computeWeekStreak(new Map(), '2026-W47'), 0);
  });

  it('averages completions per day with one decimal', () => {
    const createdAt = new Date('2026-11-12T12:00:00.000Z'); // 11 days to now

    assert.equal(averagePerDay(5, createdAt, now), 0.5);
    assert.equal(averagePerDay(0, createdAt, now), 0);
    assert.equal(averagePerDay(22, createdAt, now), 2);
  });
});
