import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'reminders_test';
process.env.LOG_LEVEL = 'error';

const { createTestServer } = await import('./helpers/server.js');
const { createReminderService } = await import('../src/services/reminders.ts');

const server = await createTestServer({ dbName: 'reminders_test', start: '2026-12-03T12:00:00.000Z' });
const skipReason = server.skipReason;

const KEYS = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) };
const DATE = '2026-12-03';

function createSender(responder = () => ({ delivered: true, gone: false, statusCode: null })) {
  const calls = [];
  return {
    calls,
    async send(subscription, payload) {
      calls.push({ subscription, payload });
      return responder({ subscription, payload, index: calls.length });
    },
  };
}

function buildReminders({ sender, maxAttempts = 5 } = {}) {
  return createReminderService({
    users: server.users,
    days: server.dayInstances,
    subscriptions: server.pushSubscriptions,
    reminders: server.pushReminders,
    sender,
    now: server.clock.now,
    maxAttempts,
  });
}

async function seedTask(user, { date = DATE, status = 'open' } = {}) {
  const series = await server.seedSeries(user);
  return server.seedDayInstance(user, series._id, { date, status });
}

async function seedDevice(user, endpoint = 'https://push.example.com/send/one') {
  return server.pushSubscriptions.upsert({
    userId: user._id,
    endpoint,
    keys: KEYS,
    userAgent: 'test device',
    now: server.clock.now(),
  });
}

async function seedUser(username, notifications = { enabled: true, summaryTime: '09:00' }, options = {}) {
  return server.createUser(username, { notifications, ...options });
}

describe('daily reminders', { skip: skipReason }, () => {
  beforeEach(() => server.reset());
  after(() => server.close());

  it('sends one neutral summary with the open task count', async () => {
    const user = await seedUser('alice');
    await seedTask(user, { status: 'open' });
    await seedTask(user, { status: 'closed' });
    await seedTask(user, { status: 'skipped' });
    await seedTask(user, { status: 'deleted' });
    await seedDevice(user);

    const sender = createSender();
    const summary = await buildReminders({ sender }).runOnce();

    assert.deepEqual(summary, { users: 1, due: 1, sent: 1, skipped: 0, failed: 0, gone: 0 });
    assert.equal(sender.calls.length, 1);
    assert.deepEqual(sender.calls[0].payload, {
      title: 'Задачи',
      body: 'Незакрытых задач: 1',
      url: `/day/${DATE}`,
      tag: `daily-${DATE}`,
    });

    const log = await server.pushReminders.find(user._id, DATE, 'daily');
    assert.equal(log.status, 'sent');
    assert.equal(log.attempts, 1);
    assert.ok(log.sentAt instanceof Date);
  });

  it('does not repeat the reminder on the same local day', async () => {
    const user = await seedUser('alice');
    await seedTask(user);
    await seedDevice(user);

    const sender = createSender();
    const service = buildReminders({ sender });
    await service.runOnce();
    const second = await service.runOnce();

    assert.equal(sender.calls.length, 1);
    assert.equal(second.skipped, 1);
    assert.equal(second.sent, 0);
  });

  it('waits until the local summary time', async () => {
    const user = await seedUser('alice', { enabled: true, summaryTime: '18:00' });
    await seedTask(user);
    await seedDevice(user);

    const sender = createSender();
    const summary = await buildReminders({ sender }).runOnce();

    assert.equal(summary.due, 0);
    assert.equal(sender.calls.length, 0);
    assert.equal(await server.pushReminders.find(user._id, DATE, 'daily'), null);
  });

  it('uses the user time zone for the due time and the day link', async () => {
    server.clock.set('2026-12-03T02:30:00.000Z');
    const user = await seedUser('alice', { enabled: true, summaryTime: '09:00' }, { timezone: 'Asia/Saigon' });
    await seedTask(user);
    await seedDevice(user);

    const sender = createSender();
    const summary = await buildReminders({ sender }).runOnce();

    assert.equal(summary.due, 1);
    assert.equal(sender.calls.length, 1);
    assert.equal(sender.calls[0].payload.url, `/day/${DATE}`);
  });

  it('ignores disabled accounts and users who opted out', async () => {
    await seedUser('enabled', { enabled: true, summaryTime: '09:00' });
    await seedUser('disabled', { enabled: true, summaryTime: '09:00' }, { status: 'disabled' });
    const optedOut = await seedUser('opted-out', { enabled: false, summaryTime: '09:00' });
    await seedTask(optedOut);
    await seedDevice(optedOut);

    const sender = createSender();
    const summary = await buildReminders({ sender }).runOnce();

    assert.equal(summary.users, 1);
    assert.equal(sender.calls.length, 0);
  });

  it('records an empty day without sending', async () => {
    const user = await seedUser('alice');
    await seedDevice(user);

    const sender = createSender();
    const service = buildReminders({ sender });
    const summary = await service.runOnce();

    assert.equal(summary.skipped, 1);
    assert.equal(sender.calls.length, 0);
    assert.equal((await server.pushReminders.find(user._id, DATE, 'daily')).status, 'empty');

    await service.runOnce();
    assert.equal(sender.calls.length, 0);
  });

  it('records a missing subscription without sending', async () => {
    const user = await seedUser('alice');
    await seedTask(user);

    const sender = createSender();
    const summary = await buildReminders({ sender }).runOnce();

    assert.equal(summary.skipped, 1);
    assert.equal(sender.calls.length, 0);
    assert.equal((await server.pushReminders.find(user._id, DATE, 'daily')).status, 'no_subscriptions');
  });

  it('counts one delivery as success and removes expired devices', async () => {
    const user = await seedUser('alice');
    await seedTask(user);
    await seedDevice(user, 'https://push.example.com/send/good');
    await seedDevice(user, 'https://push.example.com/send/gone');

    const sender = createSender(({ index }) =>
      index === 1
        ? { delivered: true, gone: false, statusCode: null }
        : { delivered: false, gone: true, statusCode: 410 },
    );
    const summary = await buildReminders({ sender }).runOnce();

    assert.equal(summary.sent, 1);
    assert.equal(summary.gone, 1);
    assert.equal(sender.calls.length, 2);

    const devices = await server.pushSubscriptions.listForUser(user._id);
    assert.deepEqual(
      devices.map((device) => device.endpoint),
      ['https://push.example.com/send/good'],
    );
    assert.equal((await server.pushReminders.find(user._id, DATE, 'daily')).status, 'sent');
  });

  it('retries transient failures up to the cap', async () => {
    const user = await seedUser('alice');
    await seedTask(user);
    await seedDevice(user);

    const sender = createSender(() => ({ delivered: false, gone: false, statusCode: 503 }));
    const service = buildReminders({ sender, maxAttempts: 3 });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const summary = await service.runOnce();
      assert.equal(summary.failed, 1, `attempt ${attempt}`);
    }

    const exhausted = await service.runOnce();
    assert.equal(exhausted.skipped, 1);
    assert.equal(sender.calls.length, 3);

    const log = await server.pushReminders.find(user._id, DATE, 'daily');
    assert.equal(log.status, 'failed');
    assert.equal(log.attempts, 3);
  });

  it('sends only the user’s own devices their own counts', async () => {
    const alice = await seedUser('alice');
    const bob = await seedUser('bob');
    await seedTask(alice);
    await seedTask(alice);
    await seedTask(bob);
    await seedDevice(alice, 'https://push.example.com/send/alice');
    await seedDevice(bob, 'https://push.example.com/send/bob');

    const sender = createSender();
    const summary = await buildReminders({ sender }).runOnce();

    assert.equal(summary.sent, 2);
    assert.equal(sender.calls.length, 2);

    const byEndpoint = new Map(sender.calls.map((call) => [call.subscription.endpoint, call.payload]));
    assert.equal(byEndpoint.get('https://push.example.com/send/alice').body, 'Незакрытых задач: 2');
    assert.equal(byEndpoint.get('https://push.example.com/send/bob').body, 'Незакрытых задач: 1');
  });

  describe('per-task reminders', () => {
    function buildTaskReminders({ sender, maxAttempts = 5 } = {}) {
      return createReminderService({
        users: server.users,
        days: server.dayInstances,
        series: server.seriesRepo,
        subscriptions: server.pushSubscriptions,
        reminders: server.pushReminders,
        sender,
        materialize: (user, date) => server.dayService.materialize(user, date, date),
        now: server.clock.now,
        maxAttempts,
      });
    }

    async function seedSeries(user, options = {}) {
      return server.seedSeries(user, {
        title: 'почистить зубы',
        recurrence: { type: 'daily', startDate: '2026-11-01' },
        ...options,
      });
    }

    it('materialises the local day and sends a per-task reminder without the daily summary', async () => {
      const user = await seedUser('alice', { enabled: false, summaryTime: '09:00' });
      const series = await seedSeries(user, { reminderTime: '08:30' });
      await seedDevice(user);

      const sender = createSender();
      const summary = await buildTaskReminders({ sender }).runOnce();

      assert.equal(summary.users, 1);
      assert.equal(summary.due, 1);
      assert.equal(summary.sent, 1);
      assert.equal(sender.calls.length, 1);
      assert.deepEqual(sender.calls[0].payload, {
        title: 'Задачи',
        body: '«почистить зубы» — ещё не выполнено',
        url: `/day/${DATE}`,
        tag: `task-${String(series._id)}-${DATE}`,
      });

      const instance = await server.dayInstances.findBySeriesDate(user._id, series._id, DATE);
      assert.equal(instance.status, 'open', 'worker materialises the local day');

      const log = await server.pushReminders.find(user._id, DATE, `task:${String(series._id)}`);
      assert.equal(log.status, 'sent');
    });

    it('waits for the task time and does not repeat on the same day', async () => {
      const user = await seedUser('alice', { enabled: false, summaryTime: '09:00' });
      await seedSeries(user, { reminderTime: '08:30' });
      await seedDevice(user);
      server.clock.set('2026-12-03T08:00:00.000Z');

      const sender = createSender();
      const service = buildTaskReminders({ sender });
      assert.equal((await service.runOnce()).due, 0);
      assert.equal(sender.calls.length, 0);

      server.clock.set('2026-12-03T08:30:00.000Z');
      await service.runOnce();
      const second = await service.runOnce();

      assert.equal(sender.calls.length, 1);
      assert.equal(second.skipped, 1);
    });

    it('does not remind about a closed or skipped occurrence', async () => {
      const user = await seedUser('alice', { enabled: false, summaryTime: '09:00' });
      const closedSeries = await seedSeries(user, { reminderTime: '08:30', title: 'закрыто' });
      const skippedSeries = await seedSeries(user, { reminderTime: '08:30', title: 'пропущено' });
      await server.seedDayInstance(user, closedSeries._id, { date: DATE, status: 'closed' });
      await server.seedDayInstance(user, skippedSeries._id, { date: DATE, status: 'skipped' });
      await seedDevice(user);

      const sender = createSender();
      await buildTaskReminders({ sender }).runOnce();

      assert.equal(sender.calls.length, 0);
      assert.equal(
        (await server.pushReminders.find(user._id, DATE, `task:${String(closedSeries._id)}`)).status,
        'closed',
      );
      assert.equal(
        (await server.pushReminders.find(user._id, DATE, `task:${String(skippedSeries._id)}`)).status,
        'skipped',
      );
    });

    it('records a task reminder without subscriptions', async () => {
      const user = await seedUser('alice', { enabled: false, summaryTime: '09:00' });
      const series = await seedSeries(user, { reminderTime: '08:30' });

      const sender = createSender();
      const summary = await buildTaskReminders({ sender }).runOnce();

      assert.equal(sender.calls.length, 0);
      assert.equal(summary.skipped, 1);
      assert.equal(
        (await server.pushReminders.find(user._id, DATE, `task:${String(series._id)}`)).status,
        'no_subscriptions',
      );
    });

    it('fires at the user local time with a browser time zone alias', async () => {
      // 2026-12-03T14:15Z is 21:15 in Asia/Ho_Chi_Minh — Node resolves that alias
      // to Asia/Saigon, while Safari stores the spelling as-is.
      server.clock.set('2026-12-03T14:15:00.000Z');
      const user = await seedUser('alice', { enabled: false, summaryTime: '09:00' }, { timezone: 'Asia/Ho_Chi_Minh' });
      const series = await seedSeries(user, { reminderTime: '21:15' });
      await seedDevice(user);

      const sender = createSender();
      const summary = await buildTaskReminders({ sender }).runOnce();

      assert.equal(summary.sent, 1);
      assert.equal(sender.calls.length, 1);
      assert.equal(sender.calls[0].payload.url, `/day/${DATE}`);
      const log = await server.pushReminders.find(user._id, DATE, `task:${String(series._id)}`);
      assert.equal(log.status, 'sent');
    });
  });
});
