import type { ErrorDetail, NotificationSettings } from '../types.ts';
import { canonicalTimeZone } from '../domain/time.ts';
import { DEFAULT_SUMMARY_TIME, isValidSummaryTime } from '../domain/notifications.ts';
import { HttpError } from '../lib/errors.ts';

const USERNAME_MIN = 3;
const USERNAME_MAX = 32;
const USERNAME_PATTERN = /^[a-z0-9_-]+$/;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
const DEFAULT_TIMEZONE = 'UTC';

export function normalizeUsername(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

function invalid(details: unknown) {
  return new HttpError(400, 'validation_error', 'Некорректные данные', details);
}

export function validateUsername(raw: unknown): string {
  const username = normalizeUsername(raw);
  const details: ErrorDetail[] = [];

  if (typeof raw !== 'string' || username.length === 0) {
    details.push({ field: 'username', message: 'Укажите имя пользователя' });
  } else if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    details.push({ field: 'username', message: `Имя пользователя: от ${USERNAME_MIN} до ${USERNAME_MAX} символов` });
  } else if (!USERNAME_PATTERN.test(username)) {
    details.push({ field: 'username', message: 'Допустимы латиница, цифры, «_» и «-»' });
  }

  if (details.length) throw invalid(details);
  return username;
}

export function validatePassword(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw invalid([{ field: 'password', message: 'Укажите пароль' }]);
  }
  if (raw.length < PASSWORD_MIN) {
    throw invalid([{ field: 'password', message: `Пароль: минимум ${PASSWORD_MIN} символов` }]);
  }
  if (raw.length > PASSWORD_MAX) {
    throw invalid([{ field: 'password', message: `Пароль: максимум ${PASSWORD_MAX} символов` }]);
  }
  return raw;
}

export function validateTimeZone(raw: unknown, { required = false }: { required?: boolean } = {}): string {
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw invalid([{ field: 'timezone', message: 'Укажите часовой пояс' }]);
    return DEFAULT_TIMEZONE;
  }

  const canonical = canonicalTimeZone(raw);
  if (!canonical) throw invalid([{ field: 'timezone', message: 'Неизвестный часовой пояс (IANA)' }]);
  return canonical;
}

/** Partial update: a missing summaryTime keeps the current one. */
export function validateNotificationSettings(
  raw: unknown,
  { fallbackSummaryTime = DEFAULT_SUMMARY_TIME }: { fallbackSummaryTime?: string } = {},
): NotificationSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw invalid([{ field: 'notifications', message: 'Ожидался объект настроек уведомлений' }]);
  }

  const stored = raw as Record<string, unknown>;
  const details: ErrorDetail[] = [];

  let enabled = false;
  if (typeof stored.enabled === 'boolean') {
    enabled = stored.enabled;
  } else {
    details.push({ field: 'notifications.enabled', message: 'Укажите enabled: true или false' });
  }

  let summaryTime = fallbackSummaryTime;
  if (stored.summaryTime !== undefined) {
    if (!isValidSummaryTime(stored.summaryTime)) {
      details.push({ field: 'notifications.summaryTime', message: 'Время в формате HH:MM' });
    } else {
      summaryTime = stored.summaryTime;
    }
  }

  if (details.length) throw invalid(details);
  return { enabled, summaryTime };
}

export function validateCredentials({ username, password }: { username?: unknown; password?: unknown } = {}): {
  username: string;
  password: string;
} {
  return { username: validateUsername(username), password: validatePassword(password) };
}
