/** Session persistence with a TTL index so Mongo cleans up expired rows. */
export function createSessionsRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ tokenHash: 1 }, { unique: true });
      await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await collection.createIndex({ userId: 1 });
    },

    async insert(session) {
      await collection.insertOne(session);
    },

    findByTokenHash(tokenHash) {
      return collection.findOne({ tokenHash });
    },

    async removeByTokenHash(tokenHash) {
      await collection.deleteOne({ tokenHash });
    },

    async update(tokenHash, patch) {
      await collection.updateOne({ tokenHash }, { $set: patch });
    },

    async deleteAllForUser(userId, { exceptTokenHash } = {}) {
      const filter = { userId };
      if (exceptTokenHash) filter.tokenHash = { $ne: exceptTokenHash };
      await collection.deleteMany(filter);
    },
  };
}
