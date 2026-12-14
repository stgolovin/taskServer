import { wipeDatabase } from '../src/db/wipe.ts';

const apply = process.argv.includes('--yes');
const { loadConfig } = await import('../src/config.ts');
const { connectMongo } = await import('../src/db.ts');
const { createLogger } = await import('../src/lib/logger.ts');

const config = loadConfig();
const logger = createLogger({ level: config.logLevel });
const { client, db } = await connectMongo({ uri: config.mongoUri, dbName: config.mongoDb, logger });

try {
  const result = await wipeDatabase(db, { apply });
  console.log(JSON.stringify(result, null, 2));

  if (!apply) {
    console.log('\nDry run. Nothing was deleted. Re-run with --yes to wipe these collections.');
  } else {
    console.log('\nDone: all user data collections are empty.');
  }
} finally {
  await client.close();
}
