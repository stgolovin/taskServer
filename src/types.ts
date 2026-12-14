/**
 * Backend contracts: Mongo document shapes, API views and domain unions.
 *
 * Everything here is a type — the module has no runtime footprint and is
 * imported with `import type` only, so it is erased by Node's type stripping.
 */
import type { ObjectId, WithId } from 'mongodb';

export type DateKey = string; // YYYY-MM-DD
export type WeekKey = string; // YYYY-Www

/* Mongo returns the same shape with an `_id`; aliases keep call sites short. */
export type UserRecord = WithId<UserDoc>;
export type SeriesRecord = WithId<SeriesDoc>;
export type DayInstanceRecord = WithId<DayInstanceDoc>;
export type WeekInstanceRecord = WithId<WeekInstanceDoc>;
export type SessionRecord = WithId<SessionDoc>;
export type PushSubscriptionRecord = WithId<PushSubscriptionDoc>;
export type ReminderRecord = WithId<ReminderDoc>;

export interface ErrorDetail {
  field: string;
  message: string;
}

/* ---------------------------------------------------------------- users -- */

export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'disabled';

export interface NotificationSettings {
  enabled: boolean;
  summaryTime: string; // HH:MM
}

export interface UserDoc {
  username: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  timezone: string;
  /** Absent on accounts created before push notifications existed. */
  notifications?: NotificationSettings;
  createdAt: Date;
  lastLoginAt: Date | null;
  lastActivityAt?: Date;
  passwordChangedAt?: Date;
  updatedAt?: Date;
}

export interface PublicUserView {
  id: string;
  username: string;
  timezone: string;
  notifications: NotificationSettings;
  role: UserRole;
  status: UserStatus;
  createdAt: string | null;
  lastLoginAt: string | null;
}

/* --------------------------------------------------------------- series -- */

export type RecurrenceType = 'once' | 'daily' | 'weekly' | 'weekly_days' | 'every_n_days' | 'weekly_flexible';
export type TimeOfDay = 'morning' | 'day' | 'evening';
export type SeriesStatus = 'active' | 'stopped';

/** Validated recurrence rule: unused fields are null, never absent. */
export interface RecurrenceRule {
  type: RecurrenceType | null;
  startDate: DateKey | null;
  weekday: number | null;
  weekdays: number[] | null;
  intervalDays: number | null;
  endDate: DateKey | null;
  maxOccurrences: number | null;
}

/** What the recurrence rules need to know about a series. */
export interface SeriesRules {
  status: SeriesStatus;
  stoppedOn: DateKey | null;
  recurrence: RecurrenceRule;
}

export interface SeriesDoc {
  userId: ObjectId;
  title: string;
  targetCount: number;
  reminderTime: string | null;
  timeOfDay: TimeOfDay | null;
  note: string | null;
  recurrence: RecurrenceRule;
  status: SeriesStatus;
  stoppedOn: DateKey | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SeriesView {
  id: string;
  title: string;
  targetCount: number;
  reminderTime: string | null;
  timeOfDay: TimeOfDay | null;
  note: string | null;
  recurrence: RecurrenceRule;
  status: SeriesStatus;
  stoppedOn: DateKey | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/* ---------------------------------------------------------- day / week -- */

export type DayStatus = 'open' | 'closed' | 'skipped' | 'deleted';
export type WeekStatus = 'open' | 'closed';
export type CellStatus = 'empty' | 'open' | 'closed';

export interface DayInstanceDoc {
  userId: ObjectId;
  seriesId: ObjectId;
  date: DateKey;
  title: string;
  targetCount: number;
  progress: number;
  status: DayStatus;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date | null;
}

export interface WeekInstanceDoc {
  userId: ObjectId;
  seriesId: ObjectId;
  week: WeekKey;
  title: string;
  status: WeekStatus;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskView {
  id: string;
  seriesId: string;
  date: DateKey;
  title: string;
  progress: number;
  targetCount: number;
  status: DayStatus;
  recurrenceType: RecurrenceType | null;
  reminderTime: string | null;
  timeOfDay: TimeOfDay | null;
  note: string | null;
  completedAt: string | null;
}

export interface WeekTaskView {
  id: string;
  seriesId: string;
  week: WeekKey;
  title: string;
  status: WeekStatus;
  completedAt: string | null;
}

export interface DaySummary {
  total: number;
  closed: number;
  skipped: number;
  open: number;
}

export interface DayView {
  date: DateKey;
  today: DateKey;
  editable: boolean;
  tasks: TaskView[];
  weeklyGoals: WeekTaskView[];
  summary: DaySummary;
  isClosed: boolean;
}

/** One cell of the range/week-strip calendar. */
export interface DayCell {
  date: DateKey;
  total: number;
  closed: number;
  skipped: number;
  open: number;
  status: CellStatus;
}

export interface WeekGoalView {
  week: WeekKey;
  start: DateKey;
  end: DateKey;
  today: DateKey;
  editable: boolean;
  goals: WeekTaskView[];
}

/* ----------------------------------------------------------- statistics -- */

export interface UserStats {
  totalTasks: number;
  plannedToday: number;
  closedToday: number;
  streakDays: number;
  closedDays: number;
  closedPct: number;
  avgPerDay: number;
  weeklyPlanned: number;
  weeklyClosed: number;
  weeklyClosedPct: number;
  weeklyStreak: number;
}

export type ActivityDay = DayCell;

export interface ActivityWeek {
  week: WeekKey;
  start: DateKey | null;
  end: DateKey;
  total: number;
  closed: number;
  open: number;
  status: CellStatus;
}

export interface ActivityHistory {
  today: DateKey;
  from: DateKey;
  to: DateKey;
  days: ActivityDay[];
  weeks: ActivityWeek[];
}

export interface SeriesStats {
  seriesId: string;
  title: string;
  kind: 'day' | 'weekly';
  planned: number;
  closed: number;
  skipped: number;
  open: number;
  completionPct: number;
  currentStreak: number;
  bestStreak: number;
  lastDoneDate: DateKey | null;
}

/* --------------------------------------------------------------- auth -- */

export interface SessionDoc {
  tokenHash: string;
  userId: ObjectId;
  userAgent: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

export interface SessionPatch {
  expiresAt?: Date;
  lastSeenAt?: Date;
}

/** Resolved cookie → session → active user context. */
export interface SessionContext {
  user: UserDoc & { _id: ObjectId };
  session: SessionDoc;
  token: string;
}

export interface PrincipalService {
  type: 'service';
}

export interface PrincipalUser {
  type: 'user';
  id: ObjectId;
  role: UserRole;
}

export type Principal = PrincipalService | PrincipalUser;

/* ---------------------------------------------------------------- push -- */

export interface PushKeys {
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionDoc {
  userId: ObjectId;
  endpoint: string;
  keys: PushKeys;
  userAgent: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  updatedAt: Date;
}

/** Payload delivered to a push endpoint; the service worker renders it. */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export type ReminderStatus = 'sent' | 'failed' | 'empty' | 'closed' | 'skipped' | 'no_subscriptions';

export interface ReminderDoc {
  userId: ObjectId;
  date: DateKey;
  /** `daily` or `task:<seriesId>`. */
  type: string;
  status: ReminderStatus;
  attempts: number;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type TaskEventType = 'completed' | 'progress' | 'reopened' | 'skipped' | 'unskipped' | 'moved' | 'deleted';

export interface TaskEventDoc {
  userId: ObjectId;
  seriesId: ObjectId;
  instanceId?: ObjectId;
  weekInstanceId?: ObjectId;
  date: DateKey | null;
  week: WeekKey | null;
  type: TaskEventType;
  delta?: number;
  from?: DateKey;
  to?: DateKey;
  at: Date;
}

/* -------------------------------------------------------------- config -- */

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  mongoUri: string;
  mongoDb: string;
  apiKey: string;
  logLevel: string;
  shutdownTimeoutMs: number;
  registrationOpen: boolean;
  cookieSecure: boolean;
  vapid: VapidConfig | null;
}
