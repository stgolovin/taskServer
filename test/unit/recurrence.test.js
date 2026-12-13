import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../src/lib/errors.js';
import {
  datesBetween,
  occurrenceIndex,
  occursInWeek,
  occursOn,
  validateSeries,
  weeksBetween,
} from '../../src/domain/recurrence.js';

const series = (recurrence, overrides = {}) => ({
  title: 'зарядка',
  targetCount: 1,
  status: 'active',
  recurrence: { startDate: '2026-11-16', ...recurrence },
  ...overrides,
});

describe('recurrence matching', () => {
  it('once matches only its start date', () => {
    const item = series({ type: 'once', startDate: '2026-11-20' });

    assert.equal(occursOn(item, '2026-11-19'), false);
    assert.equal(occursOn(item, '2026-11-20'), true);
    assert.equal(occursOn(item, '2026-11-21'), false);
  });

  it('daily matches every date from the start', () => {
    const item = series({ type: 'daily' });

    assert.equal(occursOn(item, '2026-11-15'), false);
    assert.equal(occursOn(item, '2026-11-16'), true);
    assert.equal(occursOn(item, '2026-12-31'), true);
  });

  it('weekly matches the chosen weekday', () => {
    const item = series({ type: 'weekly', weekday: 2 }); // Wednesday

    assert.equal(occursOn(item, '2026-11-18'), true);
    assert.equal(occursOn(item, '2026-11-19'), false);
    assert.equal(occursOn(item, '2026-11-25'), true);
  });

  it('weekly starts on the first matching weekday at or after startDate', () => {
    const item = series({ type: 'weekly', weekday: 0, startDate: '2026-11-18' }); // Wed, Monday wanted

    assert.equal(occursOn(item, '2026-11-18'), false);
    assert.equal(occursOn(item, '2026-11-23'), true);
    assert.equal(occursOn(item, '2026-11-30'), true);
  });

  it('every_n_days matches the interval from the start', () => {
    const item = series({ type: 'every_n_days', startDate: '2026-11-16', intervalDays: 3 });

    assert.equal(occursOn(item, '2026-11-16'), true);
    assert.equal(occursOn(item, '2026-11-17'), false);
    assert.equal(occursOn(item, '2026-11-19'), true);
    assert.equal(occursOn(item, '2026-11-22'), true);
  });

  it('stops at endDate inclusively', () => {
    const item = series({ type: 'daily', endDate: '2026-11-18' });

    assert.equal(occursOn(item, '2026-11-18'), true);
    assert.equal(occursOn(item, '2026-11-19'), false);
  });

  it('honours maxOccurrences', () => {
    const item = series({ type: 'daily', maxOccurrences: 3 });

    assert.equal(occursOn(item, '2026-11-16'), true);
    assert.equal(occursOn(item, '2026-11-18'), true);
    assert.equal(occursOn(item, '2026-11-19'), false);
  });

  it('ends on whichever condition comes first', () => {
    const byCount = series({ type: 'daily', maxOccurrences: 2, endDate: '2026-11-30' });
    assert.equal(occursOn(byCount, '2026-11-17'), true);
    assert.equal(occursOn(byCount, '2026-11-18'), false);

    const byDate = series({ type: 'daily', maxOccurrences: 10, endDate: '2026-11-17' });
    assert.equal(occursOn(byDate, '2026-11-17'), true);
    assert.equal(occursOn(byDate, '2026-11-18'), false);
  });

  it('never matches a stopped series from stoppedOn onwards', () => {
    const item = series({ type: 'daily' }, { status: 'stopped', stoppedOn: '2026-11-20' });

    assert.equal(occursOn(item, '2026-11-19'), true);
    assert.equal(occursOn(item, '2026-11-20'), false);
    assert.equal(occursOn(item, '2026-11-21'), false);
  });

  it('does not create day instances for a weekly goal', () => {
    const item = series({ type: 'weekly_flexible' });

    assert.equal(occursOn(item, '2026-11-16'), false);
    assert.equal(occursOn(item, '2026-11-22'), false);
  });

  it('numbers occurrences from one', () => {
    assert.equal(occurrenceIndex(series({ type: 'daily' }), '2026-11-16'), 1);
    assert.equal(occurrenceIndex(series({ type: 'daily' }), '2026-11-22'), 7);
    assert.equal(occurrenceIndex(series({ type: 'every_n_days', intervalDays: 3 }), '2026-11-22'), 3);
    assert.equal(occurrenceIndex(series({ type: 'weekly', weekday: 2 }), '2026-11-25'), 2);
    assert.equal(occurrenceIndex(series({ type: 'weekly', weekday: 2 }), '2026-11-26'), null);
  });

  it('lists only matching dates in a range', () => {
    const item = series({ type: 'weekly', weekday: 2 });
    assert.deepEqual(datesBetween(item, '2026-11-16', '2026-12-02'), ['2026-11-18', '2026-11-25', '2026-12-02']);
  });
});

describe('series validation', () => {
  const today = '2026-11-22';
  const valid = (overrides = {}) => ({
    title: '  почистить зубы  ',
    targetCount: 2,
    recurrence: { type: 'daily', startDate: '2026-11-22' },
    ...overrides,
  });

  it('normalizes a valid series and defaults', () => {
    assert.deepEqual(validateSeries(valid(), { today }), {
      title: 'почистить зубы',
      targetCount: 2,
      reminderTime: null,
      recurrence: {
        type: 'daily',
        startDate: '2026-11-22',
        weekday: null,
        intervalDays: null,
        endDate: null,
        maxOccurrences: null,
      },
    });
  });

  it('accepts a valid reminder time and rejects a malformed one', () => {
    const ok = validateSeries({ title: 'x', reminderTime: '08:30', recurrence: { type: 'daily' } }, { today });
    assert.equal(ok.reminderTime, '08:30');

    for (const value of ['8:30', '24:00', '08:60', 'soon']) {
      assert.throws(
        () => validateSeries({ title: 'x', reminderTime: value, recurrence: { type: 'daily' } }, { today }),
        (error) => error.details?.[0]?.field === 'reminderTime',
      );
    }

    const cleared = validateSeries({ title: 'x', reminderTime: '', recurrence: { type: 'daily' } }, { today });
    assert.equal(cleared.reminderTime, null);
  });

  it('defaults target to one and start date to today', () => {
    const result = validateSeries({ title: 'раз', recurrence: { type: 'once' } }, { today });

    assert.equal(result.targetCount, 1);
    assert.equal(result.recurrence.startDate, today);
  });

  it('accepts every recurrence type', () => {
    for (const recurrence of [
      { type: 'once', startDate: '2026-11-22' },
      { type: 'daily', startDate: '2026-11-22' },
      { type: 'weekly', startDate: '2026-11-22', weekday: 4 },
      { type: 'every_n_days', startDate: '2026-11-22', intervalDays: 10 },
      { type: 'weekly_flexible', startDate: '2026-11-22' },
    ]) {
      assert.doesNotThrow(() => validateSeries({ title: 'x', recurrence }, { today }));
    }
  });

  it('ignores end conditions for a one-off task', () => {
    const result = validateSeries(
      { title: 'x', recurrence: { type: 'once', startDate: '2026-11-22', endDate: '2026-12-01', maxOccurrences: 5 } },
      { today },
    );

    assert.equal(result.recurrence.endDate, null);
    assert.equal(result.recurrence.maxOccurrences, null);
  });

  it('rejects invalid titles and targets', () => {
    for (const [input, field] of [
      [{ title: '   ' }, 'title'],
      [{ title: 'x'.repeat(201) }, 'title'],
      [{ targetCount: 0 }, 'targetCount'],
      [{ targetCount: 11 }, 'targetCount'],
      [{ targetCount: 1.5 }, 'targetCount'],
    ]) {
      assert.throws(
        () =>
          validateSeries(
            { title: 'ok', targetCount: 1, recurrence: { type: 'daily', startDate: '2026-11-22' }, ...input },
            { today },
          ),
        (error) => error instanceof HttpError && error.details.some((detail) => detail.field === field),
        JSON.stringify(input),
      );
    }
  });

  it('rejects malformed recurrence rules', () => {
    const cases = [
      [{ type: 'sometimes' }, 'recurrence.type'],
      [{ type: 'weekly', weekday: 7 }, 'weekday'],
      [{ type: 'weekly' }, 'weekday'],
      [{ type: 'every_n_days', intervalDays: 1 }, 'intervalDays'],
      [{ type: 'every_n_days', intervalDays: 366 }, 'intervalDays'],
      [{ type: 'daily', startDate: '2026-02-30' }, 'startDate'],
      [{ type: 'daily', endDate: '2026-11-01' }, 'endDate'],
      [{ type: 'daily', maxOccurrences: 0 }, 'maxOccurrences'],
      [{ type: 'daily', maxOccurrences: 1001 }, 'maxOccurrences'],
    ];

    for (const [recurrence, field] of cases) {
      assert.throws(
        () =>
          validateSeries(
            { title: 'ok', targetCount: 1, recurrence: { startDate: '2026-11-22', ...recurrence } },
            { today },
          ),
        (error) => error instanceof HttpError && error.details.some((detail) => detail.field === field),
        JSON.stringify(recurrence),
      );
    }
  });

  it('rejects a missing or non-object payload', () => {
    for (const input of [null, undefined, 'x', []]) {
      assert.throws(() => validateSeries(input, { today }), HttpError);
    }
  });
});

describe('weekly goals', () => {
  const goal = (overrides = {}) => series({ type: 'weekly_flexible', startDate: '2026-11-18' }, overrides); // Wednesday

  it('matches the week of the start date and later weeks', () => {
    assert.equal(occursInWeek(goal(), '2026-W47'), true);
    assert.equal(occursInWeek(goal(), '2026-W48'), true);
    assert.equal(occursInWeek(goal(), '2026-W46'), false);
  });

  it('respects endDate, stop date and maxOccurrences counted in weeks', () => {
    assert.equal(
      occursInWeek(
        goal({ recurrence: { type: 'weekly_flexible', startDate: '2026-11-18', endDate: '2026-11-22' } }),
        '2026-W48',
      ),
      false,
    );

    const stopped = series(
      { type: 'weekly_flexible', startDate: '2026-11-18' },
      { status: 'stopped', stoppedOn: '2026-11-23' },
    );
    assert.equal(occursInWeek(stopped, '2026-W47'), true);
    assert.equal(occursInWeek(stopped, '2026-W48'), false);

    const limited = goal({ recurrence: { type: 'weekly_flexible', startDate: '2026-11-18', maxOccurrences: 2 } });
    assert.equal(occursInWeek(limited, '2026-W47'), true);
    assert.equal(occursInWeek(limited, '2026-W48'), true);
    assert.equal(occursInWeek(limited, '2026-W49'), false);
  });

  it('lists unique weeks for a date range', () => {
    assert.deepEqual(weeksBetween('2026-11-16', '2026-12-02'), ['2026-W47', '2026-W48', '2026-W49']);
    assert.deepEqual(weeksBetween('2026-11-22', '2026-11-16'), []);
  });
});
