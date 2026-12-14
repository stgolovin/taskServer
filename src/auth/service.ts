import { HttpError, conflict, forbidden, notFound, unauthorized } from '../lib/errors.ts';
import { normalizeNotificationSettings } from '../domain/notifications.ts';
import type { PublicUserView, UserRecord } from '../types.ts';
import { DEFAULT_SCRYPT_PARAMS, hashPassword, verifyPassword } from './passwords.ts';
import { createLoginLimiter } from './rateLimit.ts';
import type { SessionService } from './sessions.ts';
import {
  normalizeUsername,
  validateCredentials,
  validateNotificationSettings,
  validatePassword,
  validateTimeZone,
} from './validation.ts';

const GENERIC_LOGIN_ERROR = 'Неверный логин или пароль';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
}

const defaultPasswords: PasswordHasher = {
  hash: (password) => hashPassword(password, DEFAULT_SCRYPT_PARAMS),
  verify: verifyPassword,
};

/** Minimal user repository surface (see `repos/users.ts`). */
export interface AuthUsersRepo {
  countAll(): Promise<number>;
  findByUsername(username: string): Promise<UserRecord | null>;
  create(input: {
    username: string;
    passwordHash: string;
    role: 'admin' | 'user';
    timezone?: string;
    notifications?: ReturnType<typeof normalizeNotificationSettings> | null;
    at?: Date;
  }): Promise<UserRecord>;
  markLogin(id: UserRecord['_id'], at?: Date): Promise<void>;
  setPassword(id: UserRecord['_id'], passwordHash: string, at?: Date): Promise<void>;
  updateTimezone(id: UserRecord['_id'], timezone: string, at?: Date): Promise<UserRecord | null>;
  updateNotifications(
    id: UserRecord['_id'],
    notifications: ReturnType<typeof normalizeNotificationSettings>,
    at?: Date,
  ): Promise<UserRecord | null>;
}

export interface AuthServiceOptions {
  users: AuthUsersRepo;
  sessionService: SessionService;
  passwords?: PasswordHasher;
  limiter?: ReturnType<typeof createLoginLimiter>;
  clock?: () => Date;
  registrationOpen?: boolean;
}

export interface RegisterInput {
  username?: unknown;
  password?: unknown;
  timezone?: unknown;
}

export interface LoginInput extends RegisterInput {
  ip?: string | null;
  userAgent?: string | null;
}

/** Mongo duplicate-key shape, read defensively from an unknown throw value. */
function mongoProblem(error: unknown): { code?: number; keyPattern?: Record<string, unknown> } {
  return error && typeof error === 'object' ? (error as { code?: number; keyPattern?: Record<string, unknown> }) : {};
}

// Verifying against a real hash for unknown users keeps login timing flat.
let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('dummy-password-for-timing-only', DEFAULT_SCRYPT_PARAMS);
  return dummyHashPromise;
}

export function toPublicUser(user: UserRecord): PublicUserView {
  return {
    id: user._id?.toHexString?.() ?? String(user._id),
    username: user.username,
    timezone: user.timezone ?? 'UTC',
    notifications: normalizeNotificationSettings(user.notifications),
    role: user.role,
    status: user.status,
    createdAt: user.createdAt?.toISOString?.() ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString?.() ?? null,
  };
}

export function createAuthService({
  users,
  sessionService,
  passwords = defaultPasswords,
  limiter = createLoginLimiter(),
  clock = () => new Date(),
  registrationOpen = true,
}: AuthServiceOptions) {
  async function startSession(user: UserRecord, userAgent: string | null) {
    const { token } = await sessionService.start(user._id, { userAgent });
    return token;
  }

  return {
    async register(
      { username, password, timezone }: RegisterInput = {},
      { userAgent = null }: { userAgent?: string | null } = {},
    ) {
      if (!registrationOpen) {
        throw forbidden('Регистрация закрыта', 'registration_closed');
      }

      const credentials = validateCredentials({ username, password });
      const zone = validateTimeZone(timezone);
      const passwordHash = await passwords.hash(credentials.password);

      const isFirstUser = (await users.countAll()) === 0;
      const desiredRole = isFirstUser ? 'admin' : 'user';

      let user: UserRecord;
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
        const problem = mongoProblem(error);
        if (problem.code !== 11000) throw error;

        if (problem.keyPattern?.username) {
          throw conflict('Это имя уже занято', 'username_taken');
        }

        // Race: somebody else took the single admin slot between count and insert.
        if (problem.keyPattern?.role && desiredRole === 'admin') {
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
            if (mongoProblem(retryError).keyPattern?.username) {
              throw conflict('Это имя уже занято', 'username_taken');
            }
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

    async login({ username, password, ip = null, userAgent = null }: LoginInput = {}) {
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

    async logout(token: unknown) {
      await sessionService.revoke(token);
    },

    /** Used by the admin panel: never creates another admin. */
    async adminCreateUser({ username, password, timezone }: RegisterInput = {}) {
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
        if (mongoProblem(error).keyPattern?.username) throw conflict('Это имя уже занято', 'username_taken');
        throw error;
      }
    },

    async changeTimezone(user: UserRecord, timezone: unknown) {
      const zone = validateTimeZone(timezone, { required: true });
      const updated = await users.updateTimezone(user._id, zone, clock());
      if (!updated) throw notFound('Пользователь не найден');
      return updated;
    },

    async changeNotifications(user: UserRecord, notifications: unknown) {
      const current = normalizeNotificationSettings(user.notifications);
      const next = validateNotificationSettings(notifications, { fallbackSummaryTime: current.summaryTime });
      const updated = await users.updateNotifications(user._id, next, clock());
      if (!updated) throw notFound('Пользователь не найден');
      return updated;
    },

    async changePassword(
      user: UserRecord,
      { currentPassword, newPassword }: { currentPassword?: unknown; newPassword?: unknown } = {},
      { currentToken }: { currentToken?: string } = {},
    ) {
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

export type AuthService = ReturnType<typeof createAuthService>;
