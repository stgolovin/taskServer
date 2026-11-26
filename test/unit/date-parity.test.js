import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as client from '../../public/lib/dates.js';
import * as server from '../../src/domain/time.js';

const instants = [
  new Date('2026-11-22T00:00:00.000Z'),
  new Date('2026-11-22T23:59:59.000Z'),
  new Date('2026-11-23T00:00:00.000Z'),
  new Date('2026-03-08T06:30:00.000Z'),
  new Date('2026-11-01T05:30:00.000Z'),
];
const zones = ['UTC', 'Asia/Saigon', 'America/New_York', 'Asia/Kolkata'];

const dates = ['2026-01-01', '2026-02-28', '2026-11-22', '2026-11-30', '2026-12-31', '2024-02-29'];

describe('client/server date parity', () => {
  it('computes the same calendar day for the same instants and zones', () => {
    for (const instant of instants) {
      for (const zone of zones) {
        assert.equal(client.dayKey(instant, zone), server.dayKey(instant, zone), `${instant.toISOString()} ${zone}`);
        assert.equal(client.todayIn(zone, instant), server.todayIn(zone, instant), `${instant.toISOString()} ${zone}`);
      }
    }
  });

  it('adds days identically across month and year boundaries', () => {
    for (const date of dates) {
      for (const amount of [-40, -1, 0, 1, 40]) {
        assert.equal(client.addDays(date, amount), server.addDays(date, amount), `${date} ${amount}`);
      }
    }
  });

  it('agrees on weekdays and week starts', () => {
    for (const date of dates) {
      assert.equal(client.weekdayOf(date), server.weekdayOf(date), date);
      assert.equal(client.startOfWeek(date), server.startOfWeek(date), date);
    }
  });

  it('validates dates identically', () => {
    const values = [...dates, '2026-02-30', '2026-13-01', '2026-1-1', '22.11.2026', '', null, 20260101];
    for (const value of values) {
      assert.equal(client.isValidDate(value), server.isValidDate(value), String(value));
    }
  });
});
