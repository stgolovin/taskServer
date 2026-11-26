import { addDays } from '../../public/lib/dates.js';
import { ApiError } from '../../public/lib/api.js';

export const ISO = '2026-11-22T06:55:42.820Z';

export const regularUser = {
  id: '6b0291ee73b4f129b018ab15',
  username: 'alice',
  role: 'user',
  status: 'active',
  timezone: 'UTC',
  createdAt: ISO,
  lastLoginAt: ISO,
};

export const adminUser = { ...regularUser, id: '6b0291ee73b4f129b018ab16', username: 'boss', role: 'admin' };

export function weekDays() {
  return ['16', '17', '18', '19', '20', '21', '22'].map((day, index) => ({
    date: `2026-11-${day}`,
    total: 1,
    closed: index < 6 ? 1 : 0,
    skipped: 0,
    open: index < 6 ? 0 : 1,
    status: index < 6 ? 'closed' : 'open',
  }));
}

export function makeDay(overrides = {}) {
  return {
    date: '2026-11-22',
    today: '2026-11-22',
    editable: true,
    tasks: [
      {
        id: 'i1',
        seriesId: 's1',
        title: 'почистить зубы',
        progress: 1,
        targetCount: 2,
        status: 'open',
        completedAt: null,
      },
    ],
    weeklyGoals: [],
    summary: { total: 1, closed: 0, skipped: 0, open: 1 },
    isClosed: false,
    ...overrides,
  };
}

function recompute(day) {
  const closed = day.tasks.filter((task) => task.status === 'closed').length;
  const skipped = day.tasks.filter((task) => task.status === 'skipped').length;
  const total = day.tasks.length;
  day.summary = { total, closed, skipped, open: total - closed - skipped };
  day.isClosed = total > 0 && day.summary.open === 0;
}

/** Wrap every fake API method so tests can wait for real in-flight calls. */
const DEFAULT_SELF_STATS = {
  totalTasks: 3,
  plannedToday: 2,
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

function track(target, state) {
  for (const key of Object.keys(target)) {
    const value = target[key];
    if (typeof value === 'function') {
      target[key] = (...args) => {
        state.pending += 1;
        return Promise.resolve()
          .then(() => value(...args))
          .finally(() => {
            state.pending -= 1;
          });
      };
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      track(value, state);
    }
  }
}

export function createFakeApi({
  user = regularUser,
  day = makeDay(),
  week = weekDays(),
  adminUsers = [],
  adminDay = makeDay(),
  adminWeek = weekDays(),
  selfStats = DEFAULT_SELF_STATS,
  failures = {},
} = {}) {
  const state = { day: { ...day, tasks: day.tasks.map((task) => ({ ...task })) }, week };
  const calls = {
    me: 0,
    login: [],
    register: [],
    logout: 0,
    password: [],
    timezone: [],
    day: [],
    range: 0,
    progress: [],
    skip: [],
    unskip: [],
    create: [],
    weekToggle: [],
    stopSeries: [],
    stopSeriesFrom: [],
    deleteInstance: [],
    adminList: 0,
    adminUser: [],
    adminCreate: [],
    adminStatus: [],
    adminDay: [],
    adminDays: 0,
    meStats: 0,
  };

  const api = {
    calls,
    me: {
      async stats() {
        calls.meStats += 1;
        if (failures.meStats) throw failures.meStats;
        return { user, stats: { ...selfStats } };
      },
    },
    auth: {
      async me() {
        calls.me += 1;
        if (!user) throw new ApiError('unauthorized', 'Вход', { status: 401 });
        return user;
      },
      async login(username, password) {
        calls.login.push([username, password]);
        if (failures.login) throw failures.login;
        return regularUser;
      },
      async register(username, password, timezone) {
        calls.register.push([username, password, timezone]);
        if (failures.register) throw failures.register;
        return { ...regularUser, username, timezone };
      },
      async logout() {
        calls.logout += 1;
        if (failures.logout) throw failures.logout;
        return null;
      },
      async changePassword(current, next) {
        calls.password.push([current, next]);
        if (failures.password) throw failures.password;
        return null;
      },
      async updateTimezone(timezone) {
        calls.timezone.push(timezone);
        if (failures.timezone) throw failures.timezone;
        return { ...regularUser, timezone };
      },
    },
    days: {
      async getDay(date) {
        calls.day.push(date);
        if (failures.day) throw failures.day;
        const yesterday = addDays(state.day.today, -1);
        return {
          ...state.day,
          date,
          editable: state.day.editable !== false && (date === state.day.today || date === yesterday),
          canPlan: date >= state.day.today,
        };
      },
      async getRange() {
        calls.range += 1;
        if (failures.range) throw failures.range;
        return state.week.map((item) => ({ ...item }));
      },
      async setProgress(id, delta) {
        calls.progress.push([id, delta]);
        if (failures.progress) throw failures.progress;
        const task = state.day.tasks.find((item) => item.id === id);
        if (task) {
          task.progress = Math.max(0, Math.min(task.targetCount, task.progress + delta));
          task.status = task.progress >= task.targetCount ? 'closed' : 'open';
          recompute(state.day);
        }
        return task;
      },
      async skip(id) {
        calls.skip.push(id);
        const task = state.day.tasks.find((item) => item.id === id);
        if (task) {
          task.status = 'skipped';
          recompute(state.day);
        }
        return task;
      },
      async unskip(id) {
        calls.unskip.push(id);
        const task = state.day.tasks.find((item) => item.id === id);
        if (task) {
          task.status = task.progress >= task.targetCount ? 'closed' : 'open';
          recompute(state.day);
        }
        return task;
      },
      async createTask(date, body) {
        calls.create.push({ date, body });
        if (failures.createTask) throw failures.createTask;
        state.day.tasks.unshift({
          id: `new${calls.create.length}`,
          seriesId: `s${calls.create.length + 10}`,
          title: body.title,
          progress: 0,
          targetCount: body.targetCount ?? 1,
          status: 'open',
          completedAt: null,
        });
        recompute(state.day);
        return { id: 'created' };
      },
      async setWeekStatus(id, status) {
        calls.weekToggle.push([id, status]);
        const goal = state.day.weeklyGoals.find((item) => item.id === id);
        if (goal) goal.status = status;
        return goal;
      },
      async stopSeries(id, from = null) {
        if (from) {
          calls.stopSeriesFrom.push([id, from]);
          state.day.tasks = state.day.tasks.filter((task) => task.seriesId !== id);
        } else {
          calls.stopSeries.push(id);
          state.day.tasks = state.day.tasks.filter((task) => task.seriesId !== id);
        }
        recompute(state.day);
        return null;
      },
      async deleteInstance(id) {
        calls.deleteInstance.push(id);
        state.day.tasks = state.day.tasks.filter((task) => task.id !== id);
        recompute(state.day);
        return null;
      },
    },
    admin: {
      async listUsers() {
        calls.adminList += 1;
        if (failures.adminList) throw failures.adminList;
        return { users: adminUsers, pagination: { total: adminUsers.length } };
      },
      async getUser(id) {
        calls.adminUser.push(id);
        return adminUsers.find((item) => item.id === id);
      },
      async getUserDay(id, date) {
        calls.adminDay.push([id, date]);
        if (failures.adminDay) throw failures.adminDay;
        return { ...adminDay, date, editable: false, readOnly: true };
      },
      async getUserDays() {
        calls.adminDays += 1;
        if (failures.adminDays) throw failures.adminDays;
        return adminWeek.map((item) => ({ ...item }));
      },
      async createUser(username, password) {
        calls.adminCreate.push([username, password]);
        if (failures.adminCreate) throw failures.adminCreate;
        return { id: 'u9' };
      },
      async setStatus(id, status) {
        calls.adminStatus.push([id, status]);
        if (failures.adminStatus) throw failures.adminStatus;
        const entry = adminUsers.find((item) => item.id === id);
        if (entry) entry.status = status;
        return { ...entry, status };
      },
    },
  };

  const stateTracker = { pending: 0 };
  track(api, stateTracker);
  api.pending = () => stateTracker.pending;
  return api;
}
