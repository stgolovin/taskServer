import { addDays } from '../../public/lib/dates.js';
import { adminUser, regularUser } from '../helpers/fake-api.js';

export const TODAY = '2026-11-25';
export const ADMIN_TARGET_ID = regularUser.id;

export const LONG_TITLE =
  'Созвон с командой по проекту мобильного приложения и обсуждение планов на неделю, ' +
  'подготовка вопросов к руководителю и проверка макетов перед встречей';

export const selfStats = {
  totalTasks: 3,
  plannedToday: 3,
  closedToday: 1,
  streakDays: 4,
  closedDays: 10,
  closedPct: 70,
  avgPerDay: 1.1,
  weeklyPlanned: 2,
  weeklyClosed: 1,
  weeklyClosedPct: 50,
  weeklyStreak: 2,
};

const STATS = {
  totalTasks: 4,
  plannedToday: 3,
  closedToday: 2,
  streakDays: 3,
  closedDays: 9,
  closedPct: 60,
  avgPerDay: 1.2,
  weeklyPlanned: 2,
  weeklyClosed: 1,
  weeklyClosedPct: 50,
  weeklyStreak: 1,
};

export function makeDayFixture(overrides = {}) {
  return {
    date: TODAY,
    today: TODAY,
    editable: true,
    canPlan: true,
    tasks: [
      {
        id: 'i1',
        seriesId: 's1',
        title: 'Почистить зубы',
        progress: 0,
        targetCount: 1,
        status: 'open',
        recurrenceType: 'once',
      },
      {
        id: 'i2',
        seriesId: 's2',
        title: 'Выпить стакан воды',
        progress: 1,
        targetCount: 3,
        status: 'open',
        recurrenceType: 'daily',
      },
      {
        id: 'i3',
        seriesId: 's3',
        title: LONG_TITLE,
        progress: 0,
        targetCount: 1,
        status: 'open',
        recurrenceType: 'once',
      },
    ],
    weeklyGoals: [
      {
        id: 'w1',
        seriesId: 'sw1',
        week: '2026-W48',
        title: 'Сходить в спортзал три раза',
        status: 'open',
        completedAt: null,
      },
    ],
    summary: { total: 3, closed: 0, skipped: 0, open: 3 },
    isClosed: false,
    ...overrides,
  };
}

export function makeWeek(start = '2026-11-23') {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    const closed = index < 3;
    return {
      date,
      total: 2,
      closed: closed ? 2 : 0,
      skipped: 0,
      open: closed ? 0 : 2,
      status: closed ? 'closed' : 'open',
    };
  });
}

export function makeAdminUser(overrides = {}) {
  return {
    ...adminUser,
    timezone: 'UTC',
    stats: { ...STATS },
    ...overrides,
  };
}

export function makeAdminUsers(count = 10) {
  return Array.from({ length: count }, (_, index) => {
    if (index === 0) return makeAdminUser({ id: 'admin-0', username: 'admin' });
    if (index === 1) {
      return {
        ...regularUser,
        stats: { ...STATS },
        createdAt: '2026-10-01T10:00:00.000Z',
        lastLoginAt: '2026-11-25T05:00:00.000Z',
      };
    }
    return {
      ...regularUser,
      id: `user-${index}`,
      username: `user${index}`,
      status: index === 8 ? 'disabled' : 'active',
      stats: { ...STATS, totalTasks: 3 + index },
      createdAt: '2026-10-01T10:00:00.000Z',
      lastLoginAt: '2026-11-25T05:00:00.000Z',
    };
  });
}

export function makeAdminTargetUser(overrides = {}) {
  return {
    ...regularUser,
    stats: { ...STATS },
    createdAt: '2026-10-01T10:00:00.000Z',
    lastLoginAt: '2026-11-25T05:00:00.000Z',
    ...overrides,
  };
}
