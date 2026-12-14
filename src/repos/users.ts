/** User persistence. All business rules live outside; this is a thin adapter. */
import type { Collection, ObjectId } from 'mongodb';
import type { NotificationSettings, UserDoc, UserRole, UserStatus } from '../types.ts';
import { asObjectId } from '../lib/objectId.ts';

export interface CreateUserInput {
  username: string;
  passwordHash: string;
  role: UserRole;
  timezone?: string;
  notifications?: NotificationSettings | null;
  at?: Date;
}

export interface UserPage {
  limit?: number;
  offset?: number;
}

export function createUsersRepo(collection: Collection<UserDoc>) {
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

    findByUsername(username: string) {
      return collection.findOne({ username });
    },

    findById(id: ObjectId) {
      return collection.findOne({ _id: id });
    },

    async create({
      username,
      passwordHash,
      role,
      timezone = 'UTC',
      notifications = null,
      at = new Date(),
    }: CreateUserInput) {
      const now = at;
      const doc: UserDoc = {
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

    async markLogin(id: ObjectId, at = new Date()) {
      await collection.updateOne({ _id: id }, { $set: { lastLoginAt: at, lastActivityAt: at } });
    },

    async setStatus(id: ObjectId, status: UserStatus) {
      return collection.findOneAndUpdate({ _id: id }, { $set: { status } }, { returnDocument: 'after' });
    },

    async updateTimezone(id: ObjectId, timezone: string, at = new Date()) {
      return collection.findOneAndUpdate(
        { _id: id },
        { $set: { timezone, updatedAt: at } },
        { returnDocument: 'after' },
      );
    },

    async updateNotifications(id: ObjectId, notifications: NotificationSettings, at = new Date()) {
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

    listByIds(ids: string[]) {
      const objectIds = ids.map(asObjectId).filter((id): id is ObjectId => id !== null);
      if (objectIds.length === 0) return Promise.resolve([]);
      return collection.find({ _id: { $in: objectIds } }).toArray();
    },

    async setPassword(id: ObjectId, passwordHash: string, at = new Date()) {
      await collection.updateOne({ _id: id }, { $set: { passwordHash, passwordChangedAt: at } });
    },

    async list({ limit = 50, offset = 0 }: UserPage = {}) {
      const [total, docs] = await Promise.all([
        collection.countDocuments(),
        collection.find().sort({ createdAt: 1, _id: 1 }).skip(offset).limit(limit).toArray(),
      ]);
      return { total, docs };
    },
  };
}
