import { toPublicUser } from '../auth/service.js';

export const EMPTY_STATS = Object.freeze({
  totalTasks: 0,
  plannedToday: 0,
  closedToday: 0,
  streakDays: 0,
  closedDays: 0,
  closedPct: 0,
  avgPerDay: 0,
  weeklyPlanned: 0,
  weeklyClosed: 0,
  weeklyClosedPct: 0,
  weeklyStreak: 0,
});

/** Shared profile shape for the admin user card and the self profile. */
export function toProfileView(user, statsValue) {
  return {
    ...toPublicUser(user),
    stats: statsValue ?? EMPTY_STATS,
  };
}

/** The self endpoint keeps its `{ user, stats }` envelope. */
export function toSelfProfileView(user, statsValue) {
  return {
    user: toPublicUser(user),
    stats: statsValue ?? EMPTY_STATS,
  };
}
