import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { createAuthService } from './auth/service.ts';
import { createSessionService } from './auth/sessions.ts';
import { loadConfig } from './config.ts';
import { connectMongo } from './db.ts';
import { createLogger } from './lib/logger.ts';
import { createSessionsRepo } from './repos/sessions.ts';
import { createUsersRepo } from './repos/users.ts';
import { createEventsRepo } from './repos/events.ts';
import { createSeriesRepo } from './repos/series.ts';
import { createDayInstancesRepo } from './repos/dayInstances.ts';
import { createPushSubscriptionsRepo } from './repos/pushSubscriptions.ts';
import { createWeekInstancesRepo } from './repos/weekInstances.ts';
import { createDayService } from './services/days.ts';
import { createPushService } from './services/push.ts';
import { createSeriesService } from './services/series.ts';
import { createStatsService } from './stats.ts';

async function main() {
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel });

  const { client, db } = await connectMongo({
    uri: config.mongoUri,
    dbName: config.mongoDb,
    logger,
  });

  const users = createUsersRepo(db.collection('users'));
  const sessions = createSessionsRepo(db.collection('sessions'));
  const events = createEventsRepo(db.collection('task_events'));
  const seriesRepo = createSeriesRepo(db.collection('task_series'));
  const dayInstances = createDayInstancesRepo(db.collection('day_instances'));
  const weekInstances = createWeekInstancesRepo(db.collection('week_instances'));
  const pushSubscriptions = createPushSubscriptionsRepo(db.collection('push_subscriptions'));
  await users.ensureIndexes();
  await sessions.ensureIndexes();
  await events.ensureIndexes();
  await seriesRepo.ensureIndexes();
  await dayInstances.ensureIndexes();
  await weekInstances.ensureIndexes();
  await pushSubscriptions.ensureIndexes();

  const sessionService = createSessionService({ repo: sessions });
  const auth = createAuthService({
    users,
    sessionService,
    registrationOpen: config.registrationOpen,
  });
  const dayService = createDayService({ series: seriesRepo, days: dayInstances, weeks: weekInstances, events });
  const seriesService = createSeriesService({ series: seriesRepo, days: dayInstances, weeks: weekInstances });
  const stats = createStatsService({
    series: seriesRepo,
    days: dayInstances,
    weeks: weekInstances,
  });
  const push = createPushService({ repo: pushSubscriptions, vapid: config.vapid });

  const app = createApp({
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
    config,
  });
  const server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  logger.info('server listening', {
    port: config.port,
    env: config.nodeEnv,
    db: config.mongoDb,
  });

  let shuttingDown = false;

  async function shutdown(reason: string, exitCode = 0): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown started', { reason });

    const forceExit = setTimeout(() => {
      logger.error('shutdown timed out, forcing exit', { timeoutMs: config.shutdownTimeoutMs });
      process.exit(1);
    }, config.shutdownTimeoutMs);
    forceExit.unref();

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        // Don't let idle keep-alive sockets delay shutdown.
        server.closeIdleConnections?.();
      });
      await client.close();
      logger.info('shutdown complete');
      process.exit(exitCode);
    } catch (err) {
      logger.error('shutdown failed', { err });
      process.exit(1);
    }
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled rejection', { err: reason instanceof Error ? reason : new Error(String(reason)) });
    void shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (err) => {
    logger.error('uncaught exception', { err });
    void shutdown('uncaughtException', 1);
  });
}

main().catch((err) => {
  console.error(`Failed to start server: ${err.stack ?? err}`);
  process.exit(1);
});
