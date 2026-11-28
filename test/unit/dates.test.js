import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  addMonths,
  endOfMonth,
  formatDay,
  formatMonth,
  formatWeekday,
  isValidDate,
  startOfMonth,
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

  it('finds month boundaries and adds months safely', () => {
    assert.equal(startOfMonth('2026-11-22'), '2026-11-01');
    assert.equal(endOfMonth('2026-11-22'), '2026-11-30');
    assert.equal(endOfMonth('2026-02-10'), '2026-02-28');
    assert.equal(endOfMonth('2024-02-10'), '2024-02-29');

    assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
    assert.equal(addMonths('2026-01-15', -1), '2025-12-15');
    assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(addMonths('2026-11-01', 1), '2026-12-01');
  });

  it('formats a month for the Russian UI', () => {
    assert.match(formatMonth('2026-11-01'), /ноябрь 2026/i);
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
