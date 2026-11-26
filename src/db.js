import { MongoClient } from 'mongodb';

/** Connects to MongoDB. Domain indexes are owned by their repositories. */
export async function connectMongo({ uri, dbName, logger, serverSelectionTimeoutMS = 10_000 }) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS });
  await client.connect();

  const db = client.db(dbName);
  logger?.info('connected to mongodb', { db: dbName });
  return { client, db };
}

/** Cheap round-trip used by the /health endpoint. */
export async function ping(db) {
  await db.command({ ping: 1 });
}
