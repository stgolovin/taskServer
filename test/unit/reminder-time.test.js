import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseReminderTime } from '../../public/lib/reminder-time.js';

describe('reminder time parsing', () => {
  it('accepts and normalises HH:MM variants', () => {
    for (const [input, expected] of [
      ['08:30', '08:30'],
      ['8:30', '08:30'],
      ['8.30', '08:30'],
      ['23:59', '23:59'],
      ['0:05', '00:05'],
      [' 7:05 ', '07:05'],
    ]) {
      assert.deepEqual(parseReminderTime(input), { ok: true, value: expected }, input);
    }
  });

  it('treats an empty value as no reminder', () => {
    for (const value of ['', '   ', null, undefined]) {
      assert.deepEqual(parseReminderTime(value), { ok: true, value: null });
    }
  });

  it('rejects malformed or out-of-range times', () => {
    for (const value of ['25:00', '08:60', '8', '8:5', '08:305', 'abc', '-1:00']) {
      assert.deepEqual(parseReminderTime(value), { ok: false, value: null }, value);
    }
  });
});
