import { HttpError, conflict, forbidden, unauthorized } from '../lib/errors.js';
import { normalizeNotificationSettings } from '../domain/notifications.js';
import { DEFAULT_SCRYPT_PARAMS, hashPassword, verifyPassword } from './passwords.js';
import { createLoginLimiter } from './rateLimit.js';
import {
  normalizeUsername,
  validateCredentials,
  validateNotificationSettings,
  validatePassword,
  validateTimeZone,
} from './validation.js';

const GENERIC_LOGIN_ERROR = 'Неверный логин или пароль';

const defaultPasswords = {
  hash: (password) => hashPassword(password, DEFAULT_SCRYPT_PARAMS),
  verify: verifyPassword,
};

// Verifying against a real hash for unknown users keeps login timing flat.
let dummyHashPromise = null;
function dummyHash() {
  dummyHashPromise ??= hashPassword('dummy-password-for-timing-only', DEFAULT_SCRYPT_PARAMS);
  return dummyHashPromise;
}

export function toPublicUser(user) {
  return {
    id: user._id?.toHexString?.() ?? String(user._id),
    username: user.username,
    timezone: user.timezone ?? 'UTC',
    notifications: normalizeNotificationSettings(user.notifications),
    role: user.role,
    status: user.status,
    createdAt: user.createdAt?.toISOString?.() ?? user.createdAt,
    lastLoginAt: user.lastLoginAt?.toISOString?.() ?? user.lastLoginAt ?? null,
  };
}

export function createAuthService({
  users,
  sessionService,
  passwords = defaultPasswords,
  limiter = createLoginLimiter(),
  clock = () => new Date(),
  registrationOpen = true,
}) {
  async function startSession(user, userAgent) {
    const { token } = await sessionService.start(user._id, { userAgent });
    return token;
  }

  return {
    async register({ username, password, timezone } = {}, { userAgent = null } = {}) {
      if (!registrationOpen) {
        throw forbidden('Регистрация закрыта', 'registration_closed');
      }

      const credentials = validateCredentials({ username, password });
      const zone = validateTimeZone(timezone);
      const passwordHash = await passwords.hash(credentials.password);

      const isFirstUser = (await users.countAll()) === 0;
      const desiredRole = isFirstUser ? 'admin' : 'user';

      let user;
      try {
        user = await users.create({
          username: credentials.username,
          passwordHash,
          role: desiredRole,
          timezone: zone,
          notifications: normalizeNotificationSettings(),
          at: clock(),
        });
      } catch (error) {
        if (error?.code !== 11000) throw error;

        if (error.keyPattern?.username) {
          throw conflict('Это имя уже занято', 'username_taken');
        }

        // Race: somebody else took the single admin slot between count and insert.
        if (error.keyPattern?.role && desiredRole === 'admin') {
          try {
            user = await users.create({
              username: credentials.username,
              passwordHash,
              role: 'user',
              timezone: zone,
              notifications: normalizeNotificationSettings(),
              at: clock(),
            });
          } catch (retryError) {
            if (retryError?.keyPattern?.username) throw conflict('Это имя уже занято', 'username_taken');
            throw retryError;
          }
        } else {
          throw error;
        }
      }

      await users.markLogin(user._id, clock());
      const token = await startSession(user, userAgent);
      return { user, token };
    },

    async login({ username, password, ip = null, userAgent = null } = {}) {
      const normalized = normalizeUsername(username);
      const key = `${ip ?? 'unknown'}|${normalized}`;

      const gate = limiter.check(key);
      if (!gate.allowed) {
        throw new HttpError(429, 'rate_limited', 'Слишком много попыток входа. Попробуйте позже.', {
          retryAfterMs: gate.retryAfterMs,
        });
      }

      const user = await users.findByUsername(normalized);
      const storedHash = user?.passwordHash ?? (await dummyHash());
      const passwordOk = await passwords.verify(typeof password === 'string' ? password : '', storedHash);

      if (!user || !passwordOk) {
        limiter.fail(key);
        throw unauthorized(GENERIC_LOGIN_ERROR);
      }

      if (user.status !== 'active') {
        limiter.reset(key);
        throw new HttpError(403, 'account_disabled', 'Аккаунт отключён');
      }

      limiter.reset(key);
      await users.markLogin(user._id, clock());
      const token = await startSession(user, userAgent);
      return { user, token };
    },

    async logout(token) {
      await sessionService.revoke(token);
    },

    /** Used by the admin panel: never creates another admin. */
    async adminCreateUser({ username, password, timezone } = {}) {
      const credentials = validateCredentials({ username, password });
      const zone = validateTimeZone(timezone);
      const passwordHash = await passwords.hash(credentials.password);

      try {
        return await users.create({
          username: credentials.username,
          passwordHash,
          role: 'user',
          timezone: zone,
          notifications: normalizeNotificationSettings(),
        });
      } catch (error) {
        if (error?.keyPattern?.username) throw conflict('Это имя уже занято', 'username_taken');
        throw error;
      }
    },

    async changeTimezone(user, timezone) {
      const zone = validateTimeZone(timezone, { required: true });
      return users.updateTimezone(user._id, zone, clock());
    },

    async changeNotifications(user, notifications) {
      const current = normalizeNotificationSettings(user.notifications);
      const next = validateNotificationSettings(notifications, { fallbackSummaryTime: current.summaryTime });
      return users.updateNotifications(user._id, next, clock());
    },

    async changePassword(user, { currentPassword, newPassword } = {}, { currentToken } = {}) {
      const key = `password:${user._id}`;
      const gate = limiter.check(key);
      if (!gate.allowed) {
        throw new HttpError(429, 'rate_limited', 'Слишком много попыток. Попробуйте позже.', {
          retryAfterMs: gate.retryAfterMs,
        });
      }

      const currentOk = await passwords.verify(
        typeof currentPassword === 'string' ? currentPassword : '',
        user.passwordHash,
      );
      if (!currentOk) {
        limiter.fail(key);
        throw new HttpError(401, 'invalid_password', 'Текущий пароль неверен');
      }

      limiter.reset(key);

      const password = validatePassword(newPassword);
      const passwordHash = await passwords.hash(password);

      await users.setPassword(user._id, passwordHash, clock());
      await sessionService.revokeAll(user._id, { exceptToken: currentToken });
    },
  };
}
