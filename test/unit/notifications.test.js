import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_SUMMARY_TIME,
  isValidSummaryTime,
  normalizeNotificationSettings,
  timeToMinutes,
} from '../../src/domain/notifications.ts';

describe('notification settings', () => {
  it('falls back to disabled at 09:00 for legacy users', () => {
    assert.deepEqual(normalizeNotificationSettings(undefined), {
      enabled: false,
      summaryTime: DEFAULT_SUMMARY_TIME,
    });
    assert.deepEqual(normalizeNotificationSettings({ enabled: 'yes', summaryTime: '25:00' }), {
      enabled: false,
      summaryTime: DEFAULT_SUMMARY_TIME,
    });
  });

  it('keeps valid values', () => {
    assert.deepEqual(normalizeNotificationSettings({ enabled: true, summaryTime: '07:45' }), {
      enabled: true,
      summaryTime: '07:45',
    });
  });

  it('accepts only 24-hour HH:MM strings', () => {
    for (const value of ['00:00', '09:00', '23:59']) assert.equal(isValidSummaryTime(value), true, value);
    for (const value of ['9:00', '24:00', '23:60', '09:00:00', '', null, 900]) {
      assert.equal(isValidSummaryTime(value), false, String(value));
    }
  });

  it('converts times to minutes since midnight', () => {
    assert.equal(timeToMinutes('00:00'), 0);
    assert.equal(timeToMinutes('09:30'), 570);
    assert.equal(timeToMinutes('23:59'), 1439);
    assert.equal(timeToMinutes('nope'), null);
  });
});
