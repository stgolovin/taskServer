import assert from 'node:assert/strict';
import { after, test } from 'node:test';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'preflight_test';
process.env.LOG_LEVEL = 'error';

const { loadConfig } = await import('../src/config.ts');
const { connectMongo } = await import('../src/db.ts');
const { createLogger } = await import('../src/lib/logger.ts');

const config = loadConfig();
const logger = createLogger({ level: 'error', stream: { write() {} } });

let client = null;
let error = null;

try {
  ({ client } = await connectMongo({
    uri: config.mongoUri,
    dbName: config.mongoDb,
    logger,
    serverSelectionTimeoutMS: 2_000,
  }));
} catch (caught) {
  error = caught;
}

const message = `MongoDB is not reachable at ${config.mongoUri}. Start it with "npm run mongo:up".`;

if (error && process.env.REQUIRE_DB === '1') {
  test('MongoDB is reachable', () => {
    throw new Error(`${message} (${error.message})`);
  });
} else if (error) {
  test('MongoDB is reachable', { skip: `${message} Integration suites will be skipped.` }, () => {});
} else {
  test('MongoDB is reachable', () => {
    assert.ok(client, 'client is connected');
  });
  after(async () => {
    await client.close();
  });
}
