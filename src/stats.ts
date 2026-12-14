/**
 * Statistics over day instances and weekly goals. Dates are stored in the
 * user's calendar already; the user's time zone only decides "today".
 */
import { addDays, daysSince, eachDate, previousWeekKey, todayIn, weekKey, weekStart } from './domain/time.ts';
import type { createSeriesRepo } from './repos/series.ts';
import type { createDayInstancesRepo, UserDaySummaryRow } from './repos/dayInstances.ts';
import type { createWeekInstancesRepo } from './repos/weekInstances.ts';
import type {
  ActivityDay,
  ActivityHistory,
  ActivityWeek,
  CellStatus,
  SeriesRecord,
  SeriesStats,
  UserRecord,
  UserStats,
  WeekInstanceRecord,
} from './types.ts';

/** Rows may come from older aggregations without `closedCount`. */
export type DayHistoryRow = UserDaySummaryRow & { closed?: number };

/** One occurrence of a series: a date, or an ISO week for weekly goals. */
export interface OccurrenceEntry {
  key: string;
  status: string;
}

/** Consecutive closed non-empty days; today may still be open without breaking. */
export function computeStatusStreak(statuses: Map<string, CellStatus>, today: string): number {
  let cursor = today;
  if (statuses.get(today) === 'open') cursor = addDays(today, -1);

  let streak = 0;
  for (let guard = 0; guard < 400; guard += 1) {
    const status = statuses.get(cursor) ?? 'empty';
    if (status === 'open') break;
    if (status === 'closed') streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** Same idea for ISO weeks: open current week does not break the streak. */
export function computeWeekStreak(statuses: Map<string, CellStatus>, currentWeek: string): number {
  let cursor: string | null = currentWeek;
  if (!cursor) return 0;
  if (statuses.get(cursor) === 'open') cursor = previousWeekKey(cursor);

  let streak = 0;
  for (let guard = 0; guard < 60 && cursor; guard += 1) {
    const status = statuses.get(cursor) ?? 'empty';
    if (status === 'open') break;
    if (status === 'closed') streak += 1;
    cursor = previousWeekKey(cursor);
  }
  return streak;
}

/**
 * Longest and current runs of closed occurrences of one series. Occurrences
 * are `{ key, status }` sorted by key (date or ISO week). `skipped` and a past
 * `open` break the run; the current key may still be open without breaking it.
 */
export function computeOccurrenceStreak(
  entries: OccurrenceEntry[],
  currentKey: string,
): { current: number; best: number } {
  let best = 0;
  let run = 0;
  for (const entry of entries) {
    if (entry.status === 'closed') {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }

  let current = 0;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.status === 'closed') {
      current += 1;
      continue;
    }
    if (entry.status === 'open' && entry.key === currentKey) continue;
    break;
  }

  return { current, best };
}

export function averagePerDay(totalCompletions: number, registeredAt: Date, now: Date): number {
  return Math.round((totalCompletions / daysSince(registeredAt, now)) * 10) / 10;
}

/** Read-only daily history for the dashboard; no materialisation. */
export function buildDayHistory(rows: DayHistoryRow[], from: string, to: string): ActivityDay[] {
  const byDate = new Map(rows.map((row) => [row._id.date, row]));
  return eachDate(from, to).map((date) => {
    const row = byDate.get(date);
    const total = row?.total ?? 0;
    const closed = row?.closedCount ?? row?.closed ?? 0;
    const skipped = row?.skipped ?? 0;
    const open = total - closed - skipped;
    return {
      date,
      total,
      closed,
      skipped,
      open,
      status: total === 0 ? 'empty' : open === 0 ? 'closed' : 'open',
    };
  });
}

/** Read-only weekly history for the dashboard; empty weeks are included. */
export function buildWeekHistory(rows: WeekInstanceRecord[], weekKeys: string[]): ActivityWeek[] {
  const byWeek = new Map<string, { total: number; closed: number }>();
  for (const row of rows) {
    const entry = byWeek.get(row.week) ?? { total: 0, closed: 0 };
    entry.total += 1;
    if (row.status === 'closed') entry.closed += 1;
    byWeek.set(row.week, entry);
  }

  return weekKeys.map((week) => {
    const entry = byWeek.get(week) ?? { total: 0, closed: 0 };
    const open = entry.total - entry.closed;
    const start = weekStart(week);
    return {
      week,
      start,
      end: addDays(start ?? week, 6),
      total: entry.total,
      closed: entry.closed,
      open,
      status: entry.total === 0 ? 'empty' : open === 0 ? 'closed' : 'open',
    };
  });
}

const EMPTY_WEEKLY = Object.freeze({
  weeklyPlanned: 0,
  weeklyClosed: 0,
  weeklyClosedPct: 0,
  weeklyStreak: 0,
});

export interface StatsServiceOptions {
  series: ReturnType<typeof createSeriesRepo>;
  days: ReturnType<typeof createDayInstancesRepo>;
  weeks?: ReturnType<typeof createWeekInstancesRepo> | null;
  clock?: () => Date;
  periodDays?: number;
  periodWeeks?: number;
  streakWeeks?: number;
  historyWeeks?: number;
}

export function createStatsService({
  series,
  days,
  weeks = null,
  clock = () => new Date(),
  periodDays = 30,
  periodWeeks = 4,
  streakWeeks = 8,
  historyWeeks = 12,
}: StatsServiceOptions) {
  function weekKeysFor(today: string, count = streakWeeks): string[] {
    const keys: string[] = [];
    let cursor: string | null = weekKey(today);
    for (let index = 0; index < count && cursor; index += 1) {
      keys.unshift(cursor);
      cursor = previousWeekKey(cursor);
    }
    return keys;
  }

  function weeklyStats(today: string, rows: WeekInstanceRecord[]) {
    if (!weeks) return EMPTY_WEEKLY;

    const weekKeys = weekKeysFor(today);
    if (weekKeys.length === 0) return EMPTY_WEEKLY;

    const byWeek = new Map<string, { total: number; closed: number }>();
    for (const row of rows) {
      const entry = byWeek.get(row.week) ?? { total: 0, closed: 0 };
      entry.total += 1;
      if (row.status === 'closed') entry.closed += 1;
      byWeek.set(row.week, entry);
    }

    const statuses = new Map<string, CellStatus>();
    for (const week of weekKeys) {
      const entry = byWeek.get(week);
      if (!entry || entry.total === 0) statuses.set(week, 'empty');
      else if (entry.closed === entry.total) statuses.set(week, 'closed');
      else statuses.set(week, 'open');
    }

    const currentWeek = weekKeys[weekKeys.length - 1];
    const current = byWeek.get(currentWeek) ?? { total: 0, closed: 0 };
    const pctWeeks = weekKeys.slice(-periodWeeks);
    const nonEmpty = pctWeeks.filter((week) => statuses.get(week) !== 'empty');
    const closedWeeks = nonEmpty.filter((week) => statuses.get(week) === 'closed').length;

    return {
      weeklyPlanned: current.total,
      weeklyClosed: current.closed,
      weeklyClosedPct: nonEmpty.length === 0 ? 0 : Math.round((closedWeeks / nonEmpty.length) * 100),
      weeklyStreak: computeWeekStreak(statuses, currentWeek),
    };
  }

  function userStats(
    user: UserRecord,
    now: Date,
    rows: DayHistoryRow[],
    totalTasks: number,
    totalClosed: number,
    weekRows: WeekInstanceRecord[],
  ): UserStats {
    const timeZone = user.timezone ?? 'UTC';
    const today = todayIn(timeZone, now);
    const from = addDays(today, -(periodDays - 1));

    const byDate = new Map(rows.map((row) => [row._id.date, row]));
    const statuses = new Map<string, CellStatus>();

    const dayRows = eachDate(from, today).map((date) => {
      const row = byDate.get(date);
      const total = row?.total ?? 0;
      const closed = row?.closedCount ?? row?.closed ?? 0;
      const skipped = row?.skipped ?? 0;
      const open = total - closed - skipped;
      const status: CellStatus = total === 0 ? 'empty' : open === 0 ? 'closed' : 'open';
      statuses.set(date, status);
      return { date, total, closed, skipped, open, status };
    });

    const todayRow = dayRows.find((row) => row.date === today);
    const nonEmpty = dayRows.filter((row) => row.total > 0).length;
    const closedDays = dayRows.filter((row) => row.status === 'closed').length;

    return {
      totalTasks,
      plannedToday: todayRow?.total ?? 0,
      closedToday: todayRow?.closed ?? 0,
      streakDays: computeStatusStreak(statuses, today),
      closedDays,
      closedPct: nonEmpty === 0 ? 0 : Math.round((closedDays / nonEmpty) * 100),
      avgPerDay: averagePerDay(totalClosed, user.createdAt, now),
      ...weeklyStats(today, weekRows),
    };
  }

  function summarizeSeries(
    seriesDoc: SeriesRecord,
    entries: OccurrenceEntry[],
    currentKey: string,
    kind: 'day' | 'weekly',
  ): SeriesStats {
    const planned = entries.length;
    const closed = entries.filter((entry) => entry.status === 'closed').length;
    const skipped = entries.filter((entry) => entry.status === 'skipped').length;
    const streak = computeOccurrenceStreak(entries, currentKey);
    const lastClosed = entries.findLast((entry) => entry.status === 'closed');

    return {
      seriesId: String(seriesDoc._id),
      title: seriesDoc.title,
      kind,
      planned,
      closed,
      skipped,
      open: planned - closed - skipped,
      completionPct: planned === 0 ? 0 : Math.round((closed / planned) * 100),
      currentStreak: streak.current,
      bestStreak: streak.best,
      lastDoneDate: lastClosed ? (kind === 'weekly' ? weekStart(lastClosed.key) : lastClosed.key) : null,
    };
  }

  /** Read-only per-series statistics over the active series; never writes. */
  async function seriesForUser(user: UserRecord): Promise<SeriesStats[]> {
    const now = clock();
    const today = todayIn(user.timezone ?? 'UTC', now);
    const from = addDays(today, -(periodDays - 1));
    const currentWeek = weekKey(today);
    const weekKeys = weekKeysFor(today, periodWeeks);
    const oldestWeek = weekKeys[0];

    const [active, dayDocs, weekRows] = await Promise.all([
      series.activeForUser(user._id),
      days.findSeriesHistory(user._id, from, today),
      weeks && oldestWeek ? weeks.findRangeForUsers([user._id], oldestWeek, currentWeek) : [],
    ]);

    const bySeries = new Map<string, OccurrenceEntry[]>();
    for (const doc of dayDocs) {
      const key = String(doc.seriesId);
      const list = bySeries.get(key) ?? [];
      list.push({ key: doc.date, status: doc.status });
      bySeries.set(key, list);
    }

    const weeksBySeries = new Map<string, OccurrenceEntry[]>();
    for (const row of weekRows) {
      const key = String(row.seriesId);
      const list = weeksBySeries.get(key) ?? [];
      list.push({ key: row.week, status: row.status });
      weeksBySeries.set(key, list);
    }

    const result: SeriesStats[] = [];
    for (const doc of active) {
      const id = String(doc._id);
      const isWeekly = doc.recurrence?.type === 'weekly_flexible';
      const entries = isWeekly ? weeksBySeries.get(id) : bySeries.get(id);
      if (!entries || entries.length === 0) continue;
      entries.sort((a, b) => a.key.localeCompare(b.key));
      result.push(summarizeSeries(doc, entries, isWeekly ? currentWeek : today, isWeekly ? 'weekly' : 'day'));
    }

    return result.sort((a, b) => b.planned - a.planned || a.title.localeCompare(b.title, 'ru'));
  }

  async function forUsers(userDocs: UserRecord[]): Promise<Map<string, UserStats>> {
    const result = new Map<string, UserStats>();
    if (userDocs.length === 0) return result;

    const now = clock();
    const ids = userDocs.map((user) => user._id);
    const metas = userDocs.map((user) => {
      const today = todayIn(user.timezone ?? 'UTC', now);
      const from = addDays(today, -(periodDays - 1));
      return { user, today, from, weekKeys: weekKeysFor(today) };
    });

    const from = metas.reduce((min, meta) => (meta.from < min ? meta.from : min), metas[0].from);
    const to = metas.reduce((max, meta) => (meta.today > max ? meta.today : max), metas[0].today);

    const weekRanges = weeks
      ? metas
          .map((meta) => ({ oldest: meta.weekKeys[0], current: meta.weekKeys[meta.weekKeys.length - 1] }))
          .filter((range): range is { oldest: string; current: string } => Boolean(range.oldest && range.current))
      : [];
    const oldestWeek = weekRanges.reduce(
      (min, range) => (range.oldest < min ? range.oldest : min),
      weekRanges[0]?.oldest,
    );
    const currentWeek = weekRanges.reduce(
      (max, range) => (range.current > max ? range.current : max),
      weekRanges[0]?.current,
    );

    const [dayRows, activeRows, closedRows, weekRows] = await Promise.all([
      days.summariesForUsers(ids, from, to),
      series.countActiveForUsers(ids),
      days.countClosedForUsers(ids),
      weeks && oldestWeek && currentWeek ? weeks.findRangeForUsers(ids, oldestWeek, currentWeek) : [],
    ]);

    const rowsByUser = new Map<string, DayHistoryRow[]>();
    for (const row of dayRows) {
      const key = String(row._id.userId);
      const list = rowsByUser.get(key) ?? [];
      list.push(row);
      rowsByUser.set(key, list);
    }

    const activeByUser = new Map(activeRows.map((row): [string, number] => [String(row._id), row.count]));
    const closedByUser = new Map(closedRows.map((row): [string, number] => [String(row._id), row.count]));

    const weeksByUser = new Map<string, WeekInstanceRecord[]>();
    for (const row of weekRows) {
      const key = String(row.userId);
      const list = weeksByUser.get(key) ?? [];
      list.push(row);
      weeksByUser.set(key, list);
    }

    for (const meta of metas) {
      const key = String(meta.user._id);
      result.set(
        key,
        userStats(
          meta.user,
          now,
          rowsByUser.get(key) ?? [],
          activeByUser.get(key) ?? 0,
          closedByUser.get(key) ?? 0,
          weeksByUser.get(key) ?? [],
        ),
      );
    }
    return result;
  }

  async function historyForUser(user: UserRecord): Promise<ActivityHistory> {
    const now = clock();
    const today = todayIn(user.timezone ?? 'UTC', now);
    const currentWeek = weekKey(today);
    const weekKeys = weekKeysFor(today, historyWeeks);
    const from = addDays(weekStart(weekKeys[0]) ?? weekKeys[0], 0);
    const to = addDays(weekStart(weekKeys[weekKeys.length - 1]) ?? weekKeys[0], 6);

    const [dayRows, weekRows] = await Promise.all([
      days.summariesForUsers([user._id], from, to),
      weeks ? weeks.findRangeForUsers([user._id], weekKeys[0], currentWeek) : [],
    ]);

    return {
      today,
      from,
      to,
      days: buildDayHistory(dayRows, from, to),
      weeks: buildWeekHistory(weekRows, weekKeys),
    };
  }

  return { forUsers, historyForUser, seriesForUser };
}

export type StatsService = ReturnType<typeof createStatsService>;
