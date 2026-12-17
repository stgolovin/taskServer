import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  dayKey,
  daysBetween,
  eachDate,
  isEditableDate,
  isValidDate,
  isValidTimeZone,
  minutesInDay,
  normalizeTimeZone,
  previousWeekKey,
  startOfWeek,
  todayIn,
  weekKey,
  weekStart,
  weekdayOf,
} from '../../src/domain/time.ts';

describe('dates', () => {
  it('validates calendar dates strictly', () => {
    assert.equal(isValidDate('2026-11-22'), true);
    assert.equal(isValidDate('2024-02-29'), true);

    for (const value of ['2026-02-30', '2026-13-01', '2026-1-1', '22.11.2026', '', null, 20260101]) {
      assert.equal(isValidDate(value), false, String(value));
    }
  });

  it('adds days across month, year and leap boundaries', () => {
    assert.equal(addDays('2026-11-22', 1), '2026-11-23');
    assert.equal(addDays('2026-11-30', 1), '2026-12-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  });

  it('knows weekdays with Monday as zero', () => {
    assert.equal(weekdayOf('2026-11-16'), 0); // Monday
    assert.equal(weekdayOf('2026-11-22'), 6); // Sunday
    assert.equal(weekdayOf('2026-11-23'), 0);
  });

  it('finds the Monday of a week', () => {
    assert.equal(startOfWeek('2026-11-22'), '2026-11-16');
    assert.equal(startOfWeek('2026-11-16'), '2026-11-16');
    assert.equal(startOfWeek('2026-11-19'), '2026-11-16');
  });

  it('computes ISO week keys across year boundaries', () => {
    assert.equal(weekKey('2026-11-22'), '2026-W47');
    assert.equal(weekKey('2026-01-01'), '2026-W01');
    assert.equal(weekKey('2025-12-29'), '2026-W01');
    assert.equal(weekKey('2027-01-03'), '2026-W53');
  });

  it('turns a week key back into its Monday', () => {
    assert.equal(weekStart('2026-W47'), '2026-11-16');
    assert.equal(weekStart('2026-W01'), '2025-12-29');
    assert.equal(weekStart('2026-W53'), '2026-12-28');

    for (const week of ['2026-W01', '2026-W47', '2026-W53']) {
      assert.equal(weekKey(weekStart(week)), week);
    }
  });

  it('rejects malformed or non-existent week keys', () => {
    assert.equal(weekStart('2026-W54'), null);
    assert.equal(weekStart('2026-47'), null);
    assert.equal(weekStart('2026-W00'), null);
  });

  it('counts and enumerates a date range inclusively', () => {
    assert.equal(daysBetween('2026-11-16', '2026-11-22'), 6);
    assert.deepEqual(eachDate('2026-11-20', '2026-11-22'), ['2026-11-20', '2026-11-21', '2026-11-22']);
    assert.deepEqual(eachDate('2026-11-22', '2026-11-20'), []);
  });
});

describe('time zones', () => {
  const instant = new Date('2026-11-22T17:30:00.000Z');

  it('derives the calendar day per time zone', () => {
    assert.equal(dayKey(instant, 'UTC'), '2026-11-22');
    assert.equal(dayKey(instant, 'Asia/Saigon'), '2026-11-23');
    assert.equal(dayKey(instant, 'America/New_York'), '2026-11-22');
  });

  it('computes today in the user zone', () => {
    assert.equal(todayIn('Asia/Saigon', instant), '2026-11-23');
    assert.equal(todayIn('UTC', new Date('2026-11-22T23:59:59.000Z')), '2026-11-22');
    assert.equal(todayIn('UTC', new Date('2026-11-23T00:00:00.000Z')), '2026-11-23');
  });

  it('keeps today and yesterday editable', () => {
    assert.equal(isEditableDate('2026-11-22', '2026-11-22'), true);
    assert.equal(isEditableDate('2026-11-21', '2026-11-22'), true);
    assert.equal(isEditableDate('2026-11-20', '2026-11-22'), false);
    assert.equal(isEditableDate('2026-11-23', '2026-11-22'), false);
  });

  it('walks to the previous ISO week across year boundaries', () => {
    assert.equal(previousWeekKey('2026-W47'), '2026-W46');
    assert.equal(previousWeekKey('2026-W01'), '2025-W52');
  });

  it('validates IANA time zones and accepts browser aliases', () => {
    assert.equal(isValidTimeZone('Asia/Saigon'), true);
    assert.equal(isValidTimeZone('Asia/Ho_Chi_Minh'), true);
    assert.equal(isValidTimeZone('Asia/Kolkata'), true);
    assert.equal(isValidTimeZone('UTC'), true);
    assert.equal(isValidTimeZone('Europe/Berlin'), true);

    for (const value of ['Mars/Olympus', 'UTC+7', '+07:00', '', null, 'asia/saigon', 'utc']) {
      assert.equal(isValidTimeZone(value), false, String(value));
    }
  });

  it('keeps the caller spelling for an alias', () => {
    assert.equal(normalizeTimeZone('Asia/Ho_Chi_Minh'), 'Asia/Ho_Chi_Minh');
    assert.equal(normalizeTimeZone('Asia/Kolkata'), 'Asia/Kolkata');
    assert.equal(normalizeTimeZone(' Asia/Saigon '), 'Asia/Saigon');
    assert.equal(normalizeTimeZone('Europe/Berlin'), 'Europe/Berlin');
  });

  it('returns minutes since local midnight including DST', () => {
    assert.equal(minutesInDay(new Date('2026-12-03T02:30:00.000Z'), 'Asia/Saigon'), 570);
    assert.equal(minutesInDay(new Date('2026-12-03T23:30:00.000Z'), 'UTC'), 1410);
    assert.equal(minutesInDay(new Date('2026-12-03T08:00:00.000Z'), 'Europe/Berlin'), 540);
    assert.equal(minutesInDay(new Date('2026-07-01T08:00:00.000Z'), 'Europe/Berlin'), 600);
    assert.equal(minutesInDay(new Date('2026-03-29T00:30:00.000Z'), 'Europe/Berlin'), 90);
    assert.equal(minutesInDay(new Date('2026-03-29T01:30:00.000Z'), 'Europe/Berlin'), 210);
  });
});
