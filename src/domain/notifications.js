export const DEFAULT_SUMMARY_TIME = '09:00';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Settings stored on users may be missing for accounts created before push. */
export function normalizeNotificationSettings(value) {
  const enabled = value?.enabled === true;
  const summaryTime = isValidSummaryTime(value?.summaryTime) ? value.summaryTime : DEFAULT_SUMMARY_TIME;
  return { enabled, summaryTime };
}

export function isValidTimeOfDay(value) {
  return typeof value === 'string' && TIME_RE.test(value);
}

export function isValidSummaryTime(value) {
  return isValidTimeOfDay(value);
}

export function timeToMinutes(value) {
  if (!isValidSummaryTime(value)) return null;
  const [hours, minutes] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
}
