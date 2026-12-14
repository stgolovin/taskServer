import type { Collection, Filter, ObjectId } from 'mongodb';
import type { SessionDoc, SessionPatch } from '../types.ts';

/** Session persistence with a TTL index so Mongo cleans up expired rows. */
export function createSessionsRepo(collection: Collection<SessionDoc>) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ tokenHash: 1 }, { unique: true });
      await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await collection.createIndex({ userId: 1 });
    },

    async insert(session: SessionDoc) {
      await collection.insertOne(session);
    },

    findByTokenHash(tokenHash: string) {
      return collection.findOne({ tokenHash });
    },

    async removeByTokenHash(tokenHash: string) {
      await collection.deleteOne({ tokenHash });
    },

    async update(tokenHash: string, patch: SessionPatch) {
      await collection.updateOne({ tokenHash }, { $set: patch });
    },

    async deleteAllForUser(userId: ObjectId, { exceptTokenHash }: { exceptTokenHash?: string } = {}) {
      const filter: Filter<SessionDoc> = { userId };
      if (exceptTokenHash) filter.tokenHash = { $ne: exceptTokenHash };
      await collection.deleteMany(filter);
    },
  };
}
