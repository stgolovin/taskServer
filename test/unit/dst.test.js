import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as client from '../../public/lib/dates.js';
import * as server from '../../src/domain/time.js';

const cases = [
  // US spring forward: 2026-03-08, 02:00 EST -> 03:00 EDT (07:00Z).
  ['America/New_York', '2026-03-08T04:59:59Z', '2026-03-07'],
  ['America/New_York', '2026-03-08T05:00:00Z', '2026-03-08'],
  ['America/New_York', '2026-03-08T06:59:59Z', '2026-03-08'],
  ['America/New_York', '2026-03-08T07:00:00Z', '2026-03-08'],
  ['America/New_York', '2026-03-09T03:59:59Z', '2026-03-08'],
  ['America/New_York', '2026-03-09T04:00:00Z', '2026-03-09'],
  // US fall back: 2026-11-01, 02:00 EDT -> 01:00 EST (06:00Z).
  ['America/New_York', '2026-11-01T03:59:59Z', '2026-10-31'],
  ['America/New_York', '2026-11-01T04:00:00Z', '2026-11-01'],
  ['America/New_York', '2026-11-01T05:59:59Z', '2026-11-01'],
  ['America/New_York', '2026-11-01T06:00:00Z', '2026-11-01'],
  ['America/New_York', '2026-11-02T04:59:59Z', '2026-11-01'],
  ['America/New_York', '2026-11-02T05:00:00Z', '2026-11-02'],
  // EU spring forward: 2026-03-29, 01:00Z.
  ['Europe/Berlin', '2026-03-28T22:59:59Z', '2026-03-28'],
  ['Europe/Berlin', '2026-03-28T23:00:00Z', '2026-03-29'],
  ['Europe/Berlin', '2026-03-29T21:59:59Z', '2026-03-29'],
  ['Europe/Berlin', '2026-03-29T22:00:00Z', '2026-03-30'],
  // Half-hour and three-quarter-hour zones.
  ['Asia/Kolkata', '2026-11-22T18:29:59Z', '2026-11-22'],
  ['Asia/Kolkata', '2026-11-22T18:30:00Z', '2026-11-23'],
  ['Asia/Kathmandu', '2026-11-22T18:14:59Z', '2026-11-22'],
  ['Asia/Kathmandu', '2026-11-22T18:15:00Z', '2026-11-23'],
  // Southern-hemisphere DST (+10:30) and Lord Howe's 30-minute DST (+11).
  ['Australia/Adelaide', '2026-11-22T13:29:59Z', '2026-11-22'],
  ['Australia/Adelaide', '2026-11-22T13:30:00Z', '2026-11-23'],
  ['Australia/Lord_Howe', '2026-11-22T12:59:59Z', '2026-11-22'],
  ['Australia/Lord_Howe', '2026-11-22T13:00:00Z', '2026-11-23'],
  // Extremes.
  ['Pacific/Kiritimati', '2026-11-22T09:59:59Z', '2026-11-22'],
  ['Pacific/Kiritimati', '2026-11-22T10:00:00Z', '2026-11-23'],
  ['Etc/GMT+12', '2026-11-22T11:59:59Z', '2026-11-21'],
  ['Etc/GMT+12', '2026-11-22T12:00:00Z', '2026-11-22'],
];

describe('DST and non-whole-hour zones', () => {
  it('resolves calendar days identically on server and client', () => {
    for (const [zone, instant, expected] of cases) {
      const date = new Date(instant);
      assert.equal(server.dayKey(date, zone), expected, `server ${zone} ${instant}`);
      assert.equal(client.dayKey(date, zone), expected, `client ${zone} ${instant}`);
      assert.equal(server.todayIn(zone, date), expected, `server todayIn ${zone} ${instant}`);
      assert.equal(client.todayIn(zone, date), expected, `client todayIn ${zone} ${instant}`);
    }
  });

  it('keeps date arithmetic on calendar strings across DST changes', () => {
    for (const zone of ['America/New_York', 'Europe/Berlin', 'Asia/Kolkata', 'Australia/Lord_Howe']) {
      for (const date of ['2026-03-08', '2026-03-29', '2026-11-01']) {
        assert.equal(server.addDays(date, 1), client.addDays(date, 1), `${zone} ${date}`);
        assert.equal(server.startOfWeek(date), client.startOfWeek(date), `${zone} ${date}`);
      }
    }
  });
});
