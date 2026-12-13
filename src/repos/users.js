/** User persistence. All business rules live outside; this is a thin adapter. */
import { asObjectId } from '../lib/objectId.js';

export function createUsersRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ username: 1 }, { unique: true });
      // Business invariant for this iteration: exactly one admin.
      await collection.createIndex(
        { role: 1 },
        { unique: true, partialFilterExpression: { role: 'admin' }, name: 'one_admin' },
      );
      await collection.createIndex({ createdAt: 1 });
    },

    countAll() {
      return collection.countDocuments();
    },

    findByUsername(username) {
      return collection.findOne({ username });
    },

    findById(id) {
      return collection.findOne({ _id: id });
    },

    async create({ username, passwordHash, role, timezone = 'UTC', notifications = null, at = new Date() }) {
      const now = at;
      const doc = {
        username,
        passwordHash,
        role,
        status: 'active',
        timezone,
        ...(notifications ? { notifications } : {}),
        createdAt: now,
        lastLoginAt: null,
        lastActivityAt: now,
        passwordChangedAt: now,
      };
      const { insertedId } = await collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    async markLogin(id, at = new Date()) {
      await collection.updateOne({ _id: id }, { $set: { lastLoginAt: at, lastActivityAt: at } });
    },

    async setStatus(id, status) {
      return collection.findOneAndUpdate({ _id: id }, { $set: { status } }, { returnDocument: 'after' });
    },

    async updateTimezone(id, timezone, at = new Date()) {
      return collection.findOneAndUpdate(
        { _id: id },
        { $set: { timezone, updatedAt: at } },
        { returnDocument: 'after' },
      );
    },

    async updateNotifications(id, notifications, at = new Date()) {
      return collection.findOneAndUpdate(
        { _id: id },
        { $set: { notifications, updatedAt: at } },
        { returnDocument: 'after' },
      );
    },

    /** Active users who opted in to the daily reminder. */
    listNotificationUsers() {
      return collection.find({ status: 'active', 'notifications.enabled': true }).toArray();
    },

    listByIds(ids) {
      const objectIds = ids.map(asObjectId).filter(Boolean);
      if (objectIds.length === 0) return Promise.resolve([]);
      return collection.find({ _id: { $in: objectIds } }).toArray();
    },

    async setPassword(id, passwordHash, at = new Date()) {
      await collection.updateOne({ _id: id }, { $set: { passwordHash, passwordChangedAt: at } });
    },

    async list({ limit = 50, offset = 0 } = {}) {
      const [total, docs] = await Promise.all([
        collection.countDocuments(),
        collection.find().sort({ createdAt: 1, _id: 1 }).skip(offset).limit(limit).toArray(),
      ]);
      return { total, docs };
    },
  };
}
