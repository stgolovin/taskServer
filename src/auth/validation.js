import { canonicalTimeZone } from '../domain/time.js';
import { HttpError } from '../lib/errors.js';

const USERNAME_MIN = 3;
const USERNAME_MAX = 32;
const USERNAME_PATTERN = /^[a-z0-9_-]+$/;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
const DEFAULT_TIMEZONE = 'UTC';

export function normalizeUsername(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

function invalid(details) {
  return new HttpError(400, 'validation_error', 'Некорректные данные', details);
}

export function validateUsername(raw) {
  const username = normalizeUsername(raw);
  const details = [];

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

export function validatePassword(raw) {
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

export function validateTimeZone(raw, { required = false } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw invalid([{ field: 'timezone', message: 'Укажите часовой пояс' }]);
    return DEFAULT_TIMEZONE;
  }

  const canonical = canonicalTimeZone(raw);
  if (!canonical) throw invalid([{ field: 'timezone', message: 'Неизвестный часовой пояс (IANA)' }]);
  return canonical;
}

export function validateCredentials({ username, password } = {}) {
  return { username: validateUsername(username), password: validatePassword(password) };
}
