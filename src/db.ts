import { MongoClient } from 'mongodb';
import type { Db } from 'mongodb';
import type { Logger } from './lib/logger.ts';

/** Connects to MongoDB. Domain indexes are owned by their repositories. */
export interface ConnectOptions {
  uri: string;
  dbName: string;
  logger?: Logger | null;
  serverSelectionTimeoutMS?: number;
}

export interface MongoConnection {
  client: MongoClient;
  db: Db;
}

export async function connectMongo({
  uri,
  dbName,
  logger,
  serverSelectionTimeoutMS = 10_000,
}: ConnectOptions): Promise<MongoConnection> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS });
  await client.connect();

  const db = client.db(dbName);
  logger?.info('connected to mongodb', { db: dbName });
  return { client, db };
}

/** Cheap round-trip used by the /health endpoint. */
export async function ping(db: Db): Promise<void> {
  await db.command({ ping: 1 });
}
