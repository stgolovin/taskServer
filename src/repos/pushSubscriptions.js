import { asObjectId } from '../lib/objectId.js';

/** Web Push subscriptions: one document per browser/device endpoint. */
export function createPushSubscriptionsRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      // An endpoint identifies a device, so re-subscribing updates the owner.
      await collection.createIndex({ endpoint: 1 }, { unique: true });
      await collection.createIndex({ userId: 1, createdAt: 1 });
    },

    findByEndpoint(endpoint) {
      return collection.findOne({ endpoint });
    },

    countForUser(userId) {
      return collection.countDocuments({ userId });
    },

    listForUser(userId) {
      return collection.find({ userId }).sort({ createdAt: 1, _id: 1 }).toArray();
    },

    async upsert({ userId, endpoint, keys, userAgent, now }) {
      return collection.findOneAndUpdate(
        { endpoint },
        {
          $set: { userId, keys, userAgent, lastSeenAt: now, updatedAt: now },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true, returnDocument: 'after' },
      );
    },

    async deleteForUser(id, userId) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndDelete({ _id, userId });
    },

    async deleteById(id) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndDelete({ _id });
    },
  };
}
