import { ObjectId } from 'mongodb';
import request from 'supertest';
import { createApp } from '../../src/app.ts';
import { createAuthService } from '../../src/auth/service.ts';
import { createLoginLimiter } from '../../src/auth/rateLimit.ts';
import { hashPassword, verifyPassword } from '../../src/auth/passwords.ts';
import { createSessionService } from '../../src/auth/sessions.ts';
import { loadConfig } from '../../src/config.ts';
import { connectMongo } from '../../src/db.ts';
import { createLogger } from '../../src/lib/logger.ts';
import { createDayInstancesRepo } from '../../src/repos/dayInstances.ts';
import { createEventsRepo } from '../../src/repos/events.ts';
import { createPushSubscriptionsRepo } from '../../src/repos/pushSubscriptions.ts';
import { createRemindersRepo } from '../../src/repos/reminders.ts';
import { createSeriesRepo } from '../../src/repos/series.ts';
import { createSessionsRepo } from '../../src/repos/sessions.ts';
import { createUsersRepo } from '../../src/repos/users.ts';
import { createWeekInstancesRepo } from '../../src/repos/weekInstances.ts';
import { createDayService } from '../../src/services/days.ts';
import { createPushService } from '../../src/services/push.ts';
import { createSeriesService } from '../../src/services/series.ts';
import { createStatsService } from '../../src/stats.ts';
import { createClock } from './clock.js';

export const TEST_COLLECTIONS = Object.freeze([
  'users',
  'sessions',
  'task_events',
  'task_series',
  'day_instances',
  'week_instances',
  'push_subscriptions',
  'push_reminders',
]);

export const TEST_VAPID = Object.freeze({
  publicKey: 'test-public-key',
  privateKey: 'test-private-key',
  subject: 'mailto:test@example.com',
});

export const FAST_PASSWORDS = Object.freeze({
  hash: (password) => hashPassword(password, { N: 1024, r: 8, p: 1 }),
  verify: verifyPassword,
});

const DEFAULT_CREATED_AT = new Date('2026-11-01T00:00:00.000Z');
const DEFAULT_RECURRENCE = {
  type: 'daily',
  startDate: '2026-11-01',
  weekday: null,
  intervalDays: null,
  endDate: null,
  maxOccurrences: null,
};

/**
 * One MongoDB connection per test file, with the production wiring assembled
 * in exactly one place. Tests get repos/services for direct seeding and
 * fixtures for common documents.
 */
export async function createTestServer({ dbName, start = '2026-11-22T12:00:00.000Z' } = {}) {
  const config = { ...loadConfig(), cookieSecure: false };
  const logger = createLogger({
    level: process.env.TEST_LOG_LEVEL ?? 'error',
    stream: process.env.TEST_LOG_LEVEL ? process.stdout : { write() {} },
  });
  const clock = createClock(start);

  let client;
  try {
    ({ client } = await connectMongo({
      uri: config.mongoUri,
      dbName,
      logger,
      serverSelectionTimeoutMS: 2_000,
    }));
  } catch (error) {
    const message = `MongoDB unreachable at ${config.mongoUri} — start it with "npm run mongo:up" (${error.message})`;
    if (process.env.REQUIRE_DB === '1') throw new Error(message, { cause: error });
    return {
      skipReason: message,
      clock: createClock(start),
      reset: async () => {},
      close: async () => {},
    };
  }

  const db = client.db(dbName);
  const users = createUsersRepo(db.collection('users'));
  const sessionsRepo = createSessionsRepo(db.collection('sessions'));
  const events = createEventsRepo(db.collection('task_events'));
  const seriesRepo = createSeriesRepo(db.collection('task_series'));
  const dayInstances = createDayInstancesRepo(db.collection('day_instances'));
  const weekInstances = createWeekInstancesRepo(db.collection('week_instances'));
  const pushSubscriptions = createPushSubscriptionsRepo(db.collection('push_subscriptions'));
  const pushReminders = createRemindersRepo(db.collection('push_reminders'));

  await Promise.all([
    users.ensureIndexes(),
    sessionsRepo.ensureIndexes(),
    events.ensureIndexes(),
    seriesRepo.ensureIndexes(),
    dayInstances.ensureIndexes(),
    weekInstances.ensureIndexes(),
    pushSubscriptions.ensureIndexes(),
    pushReminders.ensureIndexes(),
  ]);

  const sessionService = createSessionService({ repo: sessionsRepo, clock: clock.now });
  const dayService = createDayService({
    series: seriesRepo,
    days: dayInstances,
    weeks: weekInstances,
    events,
    clock: clock.now,
  });
  const seriesService = createSeriesService({
    series: seriesRepo,
    days: dayInstances,
    weeks: weekInstances,
    clock: clock.now,
  });
  const stats = createStatsService({
    series: seriesRepo,
    days: dayInstances,
    weeks: weekInstances,
    clock: clock.now,
  });

  function buildApp({ registrationOpen = true, limiter, vapid = TEST_VAPID } = {}) {
    const auth = createAuthService({
      users,
      sessionService,
      passwords: FAST_PASSWORDS,
      limiter: limiter ?? createLoginLimiter(),
      registrationOpen,
      clock: clock.now,
    });
    const push = createPushService({ repo: pushSubscriptions, vapid, clock: clock.now });

    return createApp({
      db,
      logger,
      apiKey: config.apiKey,
      auth,
      users,
      sessionService,
      stats,
      dayService,
      seriesService,
      push,
      clock: clock.now,
      config: { ...config, registrationOpen },
    });
  }

  const app = buildApp();

  return {
    app,
    buildApp,
    db,
    client,
    clock,
    config,
    logger,
    passwords: FAST_PASSWORDS,
    users,
    sessionsRepo,
    events,
    seriesRepo,
    dayInstances,
    weekInstances,
    pushSubscriptions,
    pushReminders,
    sessionService,
    stats,
    dayService,
    seriesService,

    async reset() {
      for (const name of TEST_COLLECTIONS) await db.collection(name).deleteMany({});
      clock.reset(start);
    },

    async close() {
      await db.dropDatabase();
      await client.close();
    },

    async createUser(
      username,
      {
        role = 'user',
        timezone = 'UTC',
        createdAt = DEFAULT_CREATED_AT,
        password = 'correct horse',
        status = 'active',
        notifications = null,
      } = {},
    ) {
      const _id = new ObjectId();
      const doc = {
        _id,
        username,
        passwordHash: await FAST_PASSWORDS.hash(password),
        role,
        status,
        timezone,
        ...(notifications ? { notifications } : {}),
        createdAt,
        lastLoginAt: null,
        lastActivityAt: createdAt,
        passwordChangedAt: createdAt,
      };
      await users.collection.insertOne(doc);
      return doc;
    },

    async loginAs(username, password = 'correct horse') {
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ username, password }).expect(200);
      return agent;
    },

    async seedSeries(user, overrides = {}) {
      const at = clock.now();
      const doc = {
        userId: user._id,
        title: 'series',
        targetCount: 1,
        status: 'active',
        stoppedOn: null,
        createdAt: at,
        updatedAt: at,
        ...overrides,
        recurrence: { ...DEFAULT_RECURRENCE, ...(overrides.recurrence ?? {}) },
      };
      const { insertedId } = await seriesRepo.collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    async seedDayInstance(user, seriesId, overrides = {}) {
      const at = clock.now();
      const status = overrides.status ?? 'open';
      const doc = {
        userId: user._id,
        seriesId,
        date: '2026-11-22',
        title: 'task',
        targetCount: 1,
        progress: status === 'closed' ? 1 : 0,
        status,
        closedAt: status === 'closed' ? at : null,
        createdAt: at,
        updatedAt: at,
        ...overrides,
      };
      const { insertedId } = await dayInstances.collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    async seedWeekInstance(user, seriesId, week, overrides = {}) {
      const at = clock.now();
      const doc = {
        userId: user._id,
        seriesId,
        week,
        title: 'weekly',
        status: 'open',
        completedAt: null,
        createdAt: at,
        updatedAt: at,
        ...overrides,
      };
      const { insertedId } = await weekInstances.collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },
  };
}
