import { toPublicUser } from '../auth/service.ts';
import type { PublicUserView, UserRecord, UserStats } from '../types.ts';

export const EMPTY_STATS: Readonly<UserStats> = Object.freeze({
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
export function toProfileView(
  user: UserRecord,
  statsValue?: UserStats | null,
): PublicUserView & {
  stats: UserStats;
} {
  return {
    ...toPublicUser(user),
    stats: statsValue ?? EMPTY_STATS,
  };
}

/** The self endpoint keeps its `{ user, stats }` envelope. */
export function toSelfProfileView(
  user: UserRecord,
  statsValue?: UserStats | null,
): { user: PublicUserView; stats: UserStats } {
  return {
    user: toPublicUser(user),
    stats: statsValue ?? EMPTY_STATS,
  };
}
