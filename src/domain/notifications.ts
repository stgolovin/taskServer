import type { NotificationSettings } from '../types.ts';

export const DEFAULT_SUMMARY_TIME = '09:00';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Settings stored on users may be missing for accounts created before push. */
export function normalizeNotificationSettings(value?: unknown): NotificationSettings {
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const enabled = stored.enabled === true;
  const summaryTime = isValidSummaryTime(stored.summaryTime) ? stored.summaryTime : DEFAULT_SUMMARY_TIME;
  return { enabled, summaryTime };
}

export function isValidTimeOfDay(value: unknown): value is string {
  return typeof value === 'string' && TIME_RE.test(value);
}

export function isValidSummaryTime(value: unknown): value is string {
  return isValidTimeOfDay(value);
}

export function timeToMinutes(value: unknown): number | null {
  if (!isValidSummaryTime(value)) return null;
  const [hours, minutes] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
}
