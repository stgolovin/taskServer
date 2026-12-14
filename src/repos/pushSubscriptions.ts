import type { Collection, ObjectId } from 'mongodb';
import type { PushKeys, PushSubscriptionDoc } from '../types.ts';
import { asObjectId } from '../lib/objectId.ts';

/** Web Push subscriptions: one document per browser/device endpoint. */
export function createPushSubscriptionsRepo(collection: Collection<PushSubscriptionDoc>) {
  return {
    collection,

    async ensureIndexes() {
      // An endpoint identifies a device, so re-subscribing updates the owner.
      await collection.createIndex({ endpoint: 1 }, { unique: true });
      await collection.createIndex({ userId: 1, createdAt: 1 });
    },

    findByEndpoint(endpoint: string) {
      return collection.findOne({ endpoint });
    },

    countForUser(userId: ObjectId) {
      return collection.countDocuments({ userId });
    },

    listForUser(userId: ObjectId) {
      return collection.find({ userId }).sort({ createdAt: 1, _id: 1 }).toArray();
    },

    async upsert({
      userId,
      endpoint,
      keys,
      userAgent,
      now,
    }: {
      userId: ObjectId;
      endpoint: string;
      keys: PushKeys;
      userAgent: string | null;
      now: Date;
    }) {
      const doc = await collection.findOneAndUpdate(
        { endpoint },
        {
          $set: { userId, keys, userAgent, lastSeenAt: now, updatedAt: now },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true, returnDocument: 'after' },
      );
      if (!doc) throw new Error('push subscription upsert returned no document');
      return doc;
    },

    async deleteForUser(id: string | ObjectId, userId: ObjectId) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndDelete({ _id, userId });
    },

    async deleteById(id: string | ObjectId) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndDelete({ _id });
    },
  };
}
