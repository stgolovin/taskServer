import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStatsService } from '../../src/stats.js';

const user = { _id: 'u1', timezone: 'UTC' };
const now = new Date('2026-11-22T12:00:00.000Z');

function service({ dayRows = [], weekRows = [] } = {}) {
  const calls = { days: [], weeks: [] };
  const stats = createStatsService({
    series: { countActiveForUsers: async () => [] },
    days: {
      summariesForUsers: async (ids, from, to) => {
        calls.days.push({ ids, from, to });
        return dayRows;
      },
    },
    weeks: {
      findRangeForUsers: async (ids, from, to) => {
        calls.weeks.push({ ids, from, to });
        return weekRows;
      },
    },
    clock: () => now,
  });
  return { stats, calls };
}

describe('stats history', () => {
  it('builds 84 days and 12 weeks ending today', async () => {
    const dayRows = [
      { _id: { date: '2026-11-22' }, total: 2, closedCount: 1, skipped: 0 },
      { _id: { date: '2026-11-21' }, total: 1, closedCount: 1, skipped: 0 },
      { _id: { date: '2026-11-20' }, total: 1, closedCount: 0, skipped: 1 },
    ];
    const weekRows = [
      { week: '2026-W47', status: 'closed' },
      { week: '2026-W47', status: 'open' },
      { week: '2026-W46', status: 'closed' },
    ];
    const { stats, calls } = service({ dayRows, weekRows });

    const history = await stats.historyForUser(user);

    assert.equal(history.today, '2026-11-22');
    assert.equal(history.from, '2026-08-31');
    assert.equal(history.to, '2026-11-22');
    assert.equal(history.days.length, 84);
    assert.equal(history.days[0].date, '2026-08-31');
    assert.equal(history.days.at(-1).date, '2026-11-22');
    assert.equal(history.weeks.length, 12);
    assert.equal(history.weeks[0].week, '2026-W36');
    assert.equal(history.weeks.at(-1).week, '2026-W47');

    const today = history.days.at(-1);
    assert.deepEqual(today, { date: '2026-11-22', total: 2, closed: 1, skipped: 0, open: 1, status: 'open' });
    const skipped = history.days.find((day) => day.date === '2026-11-20');
    assert.equal(skipped.open, 0);
    assert.equal(skipped.status, 'closed');

    const currentWeek = history.weeks.at(-1);
    assert.equal(currentWeek.start, '2026-11-16');
    assert.equal(currentWeek.end, '2026-11-22');
    assert.equal(currentWeek.status, 'open');
    assert.equal(currentWeek.open, 1);

    assert.equal(calls.days.length, 1);
    assert.equal(calls.weeks.length, 1);
    assert.deepEqual(calls.days[0], { ids: ['u1'], from: '2026-08-31', to: '2026-11-22' });
  });

  it('returns empty days and weeks when there is no data', async () => {
    const { stats } = service();
    const history = await stats.historyForUser(user);

    assert.equal(history.days.length, 84);
    assert.ok(history.days.every((day) => day.status === 'empty' && day.total === 0));
    assert.equal(history.weeks.length, 12);
    assert.ok(history.weeks.every((week) => week.status === 'empty'));
  });
});
