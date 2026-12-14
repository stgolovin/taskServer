import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { averagePerDay, computeOccurrenceStreak, computeStatusStreak, computeWeekStreak } from '../../src/stats.ts';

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

  it('counts per-series streaks over scheduled occurrences', () => {
    const entries = [
      { key: '2026-11-18', status: 'closed' },
      { key: '2026-11-19', status: 'closed' },
      { key: '2026-11-20', status: 'open' },
      { key: '2026-11-21', status: 'closed' },
      { key: '2026-11-22', status: 'closed' },
    ];

    assert.deepEqual(computeOccurrenceStreak(entries, '2026-11-22'), { current: 2, best: 2 });
    assert.deepEqual(computeOccurrenceStreak([], '2026-11-22'), { current: 0, best: 0 });
  });

  it('does not break a per-series streak while today is still open', () => {
    const entries = [
      { key: '2026-11-20', status: 'closed' },
      { key: '2026-11-21', status: 'closed' },
      { key: '2026-11-22', status: 'open' },
    ];

    assert.deepEqual(computeOccurrenceStreak(entries, '2026-11-22'), { current: 2, best: 2 });
  });

  it('breaks a per-series streak on a skipped or a past open occurrence', () => {
    const skippedToday = [
      { key: '2026-11-21', status: 'closed' },
      { key: '2026-11-22', status: 'skipped' },
    ];
    assert.deepEqual(computeOccurrenceStreak(skippedToday, '2026-11-22'), { current: 0, best: 1 });

    const pastOpen = [
      { key: '2026-11-20', status: 'closed' },
      { key: '2026-11-21', status: 'open' },
      { key: '2026-11-22', status: 'closed' },
    ];
    assert.deepEqual(computeOccurrenceStreak(pastOpen, '2026-11-22'), { current: 1, best: 1 });
  });

  it('counts per-week streaks for weekly goals', () => {
    const entries = [
      { key: '2026-W45', status: 'closed' },
      { key: '2026-W46', status: 'closed' },
      { key: '2026-W47', status: 'open' },
    ];

    assert.deepEqual(computeOccurrenceStreak(entries, '2026-W47'), { current: 2, best: 2 });
  });
});
