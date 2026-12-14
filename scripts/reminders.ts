import { loadConfig } from '../src/config.ts';
import { connectMongo } from '../src/db.ts';
import { createLogger } from '../src/lib/logger.ts';
import { createDayInstancesRepo } from '../src/repos/dayInstances.ts';
import { createPushSubscriptionsRepo } from '../src/repos/pushSubscriptions.ts';
import { createRemindersRepo } from '../src/repos/reminders.ts';
import { createSeriesRepo } from '../src/repos/series.ts';
import { createUsersRepo } from '../src/repos/users.ts';
import { createWeekInstancesRepo } from '../src/repos/weekInstances.ts';
import { createDayService } from '../src/services/days.ts';
import { createPushSender } from '../src/services/pushSender.ts';
import { createReminderService } from '../src/services/reminders.ts';

const TICK_MS = 60_000;

/**
 * Reminder worker: sends the daily push summary. Runs as its own container
 * (`--once` executes a single pass for local checks and scripts).
 */
async function main() {
  const once = process.argv.includes('--once');
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel });

  if (!config.vapid) {
    throw new Error('Push disabled: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT');
  }

  const { client, db } = await connectMongo({
    uri: config.mongoUri,
    dbName: config.mongoDb,
    logger,
  });

  const users = createUsersRepo(db.collection('users'));
  const days = createDayInstancesRepo(db.collection('day_instances'));
  const weeks = createWeekInstancesRepo(db.collection('week_instances'));
  const series = createSeriesRepo(db.collection('task_series'));
  const subscriptions = createPushSubscriptionsRepo(db.collection('push_subscriptions'));
  const reminders = createRemindersRepo(db.collection('push_reminders'));
  await Promise.all([
    users.ensureIndexes(),
    days.ensureIndexes(),
    weeks.ensureIndexes(),
    series.ensureIndexes(),
    subscriptions.ensureIndexes(),
    reminders.ensureIndexes(),
  ]);

  const dayService = createDayService({ series, days, weeks });

  const service = createReminderService({
    users,
    days,
    series,
    subscriptions,
    reminders,
    materialize: (user, date) => dayService.materialize(user, date, date),
    sender: createPushSender({ vapid: config.vapid }),
    logger,
  });

  if (once) {
    const summary = await service.runOnce();
    logger.info('reminder pass complete', { ...summary });
    await client.close();
    return;
  }

  let timer: NodeJS.Timeout | null = null;
  let running = false;
  let stopping = false;

  async function tick() {
    if (running || stopping) return;
    running = true;
    try {
      const summary = await service.runOnce();
      if (summary.due > 0) logger.info('reminder pass complete', { ...summary });
    } catch (error) {
      logger.error('reminder pass failed', { err: error });
    } finally {
      running = false;
      if (!stopping) timer = setTimeout(tick, TICK_MS);
    }
  }

  function stop(reason: string): void {
    if (stopping) return;
    stopping = true;
    logger.info('reminder worker stopping', { reason });
    if (timer) clearTimeout(timer);
    void client
      .close()
      .catch((error) => logger.error('reminder worker close failed', { err: error }))
      .finally(() => process.exit(0));
  }

  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('unhandledRejection', (error) => {
    logger.error('unhandled rejection', { err: error instanceof Error ? error : new Error(String(error)) });
    stop('unhandledRejection');
  });
  process.on('uncaughtException', (error) => {
    logger.error('uncaught exception', { err: error });
    stop('uncaughtException');
  });

  logger.info('reminder worker started', { tickMs: TICK_MS });
  await tick();
}

main().catch((error) => {
  console.error(`Failed to start reminder worker: ${error.stack ?? error}`);
  process.exit(1);
});
