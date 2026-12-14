import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'wipe_test';
process.env.LOG_LEVEL = 'error';

const { loadConfig } = await import('../src/config.ts');
const { connectMongo } = await import('../src/db.ts');
const { createLogger } = await import('../src/lib/logger.ts');
const { WIPE_COLLECTIONS, wipeDatabase } = await import('../src/db/wipe.ts');

const config = loadConfig();
const logger = createLogger({ level: 'error', stream: { write() {} } });

let client;
let db;
let skipReason;

try {
  ({ client, db } = await connectMongo({
    uri: config.mongoUri,
    dbName: config.mongoDb,
    logger,
    serverSelectionTimeoutMS: 2_000,
  }));
} catch (err) {
  if (process.env.REQUIRE_DB === '1') throw err;
  skipReason = `MongoDB unreachable at ${config.mongoUri} (${err.message})`;
}

async function seed() {
  const now = new Date();
  await db
    .collection('users')
    .insertOne({ username: 'a', passwordHash: 'x', role: 'user', status: 'active', createdAt: now });
  await db
    .collection('sessions')
    .insertOne({ tokenHash: 'h', userId: 'u', createdAt: now, lastSeenAt: now, expiresAt: now });
  await db.collection('task_events').insertOne({ userId: 'u', taskId: 't', type: 'completed', at: now });
  await db.collection('task_series').insertOne({ userId: 'u', title: 'series', createdAt: now, updatedAt: now });
  await db.collection('day_instances').insertOne({ userId: 'u', date: '2026-11-22', createdAt: now, updatedAt: now });
  await db.collection('week_instances').insertOne({ userId: 'u', week: '2026-W47', createdAt: now, updatedAt: now });
  await db
    .collection('push_subscriptions')
    .insertOne({ userId: 'u', endpoint: 'https://push.example.com/1', createdAt: now, updatedAt: now });
  await db
    .collection('push_reminders')
    .insertOne({ userId: 'u', date: '2026-11-22', type: 'daily', status: 'sent', createdAt: now });
}

describe('database wipe', { skip: skipReason }, () => {
  beforeEach(async () => {
    for (const name of WIPE_COLLECTIONS) await db.collection(name).deleteMany({});
    await seed();
  });

  after(async () => {
    await db.dropDatabase();
    await client.close();
  });

  it('is a dry run by default', async () => {
    const result = await wipeDatabase(db);

    assert.equal(result.applied, false);
    assert.deepEqual(result.collections, {
      task_events: 1,
      task_series: 1,
      day_instances: 1,
      week_instances: 1,
      push_subscriptions: 1,
      push_reminders: 1,
      sessions: 1,
      users: 1,
    });

    for (const name of WIPE_COLLECTIONS) {
      assert.equal(await db.collection(name).countDocuments(), 1, `${name} must be untouched`);
    }
  });

  it('empties every collection when applied', async () => {
    const result = await wipeDatabase(db, { apply: true });

    assert.equal(result.applied, true);
    for (const name of WIPE_COLLECTIONS) {
      assert.equal(await db.collection(name).countDocuments(), 0, `${name} must be empty`);
    }
  });
});
