import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  formatDay,
  formatWeekday,
  isValidDate,
  startOfWeek,
  todayIn,
  weekdayOf,
} from '../../public/lib/dates.js';

describe('client date helpers', () => {
  it('computes today in the user zone', () => {
    const instant = new Date('2026-11-22T17:30:00.000Z');

    assert.equal(todayIn('UTC', instant), '2026-11-22');
    assert.equal(todayIn('Asia/Saigon', instant), '2026-11-23');
    assert.equal(todayIn('America/New_York', instant), '2026-11-22');
  });

  it('adds days across boundaries and finds Mondays', () => {
    assert.equal(addDays('2026-11-22', 1), '2026-11-23');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(weekdayOf('2026-11-22'), 6);
    assert.equal(startOfWeek('2026-11-22'), '2026-11-16');
  });

  it('validates real calendar dates', () => {
    assert.equal(isValidDate('2026-11-22'), true);
    assert.equal(isValidDate('2024-02-29'), true);
    assert.equal(isValidDate('2026-02-30'), false);
    assert.equal(isValidDate('2026-13-01'), false);
    assert.equal(isValidDate('22.11.2026'), false);
  });

  it('formats a day for the Russian UI', () => {
    assert.match(formatDay('2026-11-22'), /22 ноября/);
    assert.match(formatWeekday('2026-11-22'), /вс/);
  });
});
