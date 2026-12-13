import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  adminReducer,
  authReducer,
  createStore,
  dayReducer,
  initialAdmin,
  initialAuth,
  initialDay,
  initialProfile,
  profileReducer,
  rootReducer,
  summarizeTasks,
} from '../../public/lib/state.js';

const task = (id, overrides = {}) => ({
  id,
  title: `task ${id}`,
  progress: 0,
  targetCount: 1,
  status: 'open',
  ...overrides,
});

describe('auth reducer', () => {
  it('starts unknown and becomes authenticated', () => {
    assert.equal(initialAuth.status, 'unknown');

    const state = authReducer(initialAuth, { type: 'auth/setUser', user: { id: 'u1', role: 'admin' } });
    assert.equal(state.status, 'authenticated');
    assert.equal(state.user.role, 'admin');
    assert.equal(state.pending, false);
  });

  it('clears back to anonymous and tracks errors', () => {
    const state = authReducer({ ...initialAuth, status: 'authenticated', user: { id: 'u1' } }, { type: 'auth/clear' });
    assert.equal(state.status, 'anonymous');
    assert.equal(state.user, null);

    const failed = authReducer(authReducer(initialAuth, { type: 'auth/pending' }), {
      type: 'auth/setError',
      error: { message: 'Нет' },
    });
    assert.equal(failed.pending, false);
    assert.deepEqual(failed.error, { message: 'Нет' });
  });
});

describe('day reducer', () => {
  it('starts empty and idle', () => {
    assert.equal(initialDay.date, null);
    assert.deepEqual(initialDay.tasks, []);
    assert.equal(initialDay.loading, false);
  });

  it('stores a loaded day together with its week', () => {
    const weekDays = [{ date: '2026-11-16' }, { date: '2026-11-22' }];
    const state = dayReducer(
      { ...initialDay, loading: true },
      {
        type: 'day/loaded',
        day: {
          date: '2026-11-22',
          tasks: [task('i1')],
          summary: { total: 1, open: 1 },
          isClosed: false,
          editable: true,
        },
        weekDays,
        weekEditable: true,
      },
    );

    assert.equal(state.date, '2026-11-22');
    assert.equal(state.tasks.length, 1);
    assert.equal(state.weekDays.length, 2);
    assert.equal(state.weekStart, '2026-11-16');
    assert.equal(state.weekEnd, '2026-11-22');
    assert.equal(state.weekEditable, true);
    assert.equal(state.loading, false);
  });

  it('opens, loads and closes the month panel', () => {
    const started = dayReducer(initialDay, { type: 'day/monthLoadStarted', start: '2026-11-01' });
    assert.equal(started.month.open, true);
    assert.equal(started.month.loading, true);
    assert.equal(started.month.start, '2026-11-01');

    const loaded = dayReducer(started, {
      type: 'day/monthLoaded',
      start: '2026-11-01',
      days: [{ date: '2026-11-01' }],
    });
    assert.equal(loaded.month.loading, false);
    assert.equal(loaded.month.days.length, 1);

    const failed = dayReducer(loaded, { type: 'day/monthLoadFailed', error: { message: 'boom' } });
    assert.equal(failed.month.error.message, 'boom');

    const closed = dayReducer(failed, { type: 'day/monthClosed' });
    assert.equal(closed.month.open, false);
    assert.equal(closed.month.error, null);
  });

  it('closes the month when a day starts loading', () => {
    const open = dayReducer(initialDay, { type: 'day/monthLoadStarted', start: '2026-11-01' });
    const next = dayReducer(open, { type: 'day/loadStarted' });
    assert.equal(next.month.open, false);
  });

  it('records failures and clears errors', () => {
    const failed = dayReducer(initialDay, { type: 'day/loadFailed', error: { message: 'boom' } });
    assert.equal(failed.loading, false);
    assert.equal(failed.error.message, 'boom');

    const cleared = dayReducer(failed, { type: 'day/clearError' });
    assert.equal(cleared.error, null);
    assert.equal(cleared.errorScope, null);
  });

  it('remembers whether an error belongs to the add form', () => {
    const formError = dayReducer(initialDay, {
      type: 'day/setError',
      error: { message: 'Не добавилось' },
      scope: 'form',
    });
    assert.equal(formError.errorScope, 'form');

    const pageError = dayReducer(initialDay, { type: 'day/setError', error: { message: 'boom' } });
    assert.equal(pageError.errorScope, 'page');

    assert.equal(dayReducer(formError, { type: 'day/clearError' }).errorScope, null);
  });
});

describe('profile reducer', () => {
  it('loads the signed-in profile and clears it', () => {
    const loading = profileReducer(initialProfile, { type: 'profile/loadStarted' });
    assert.equal(loading.loading, true);

    const loaded = profileReducer(loading, {
      type: 'profile/loaded',
      user: { id: 'u1' },
      stats: { totalTasks: 1 },
      activity: { days: [{ date: '2026-11-22' }], weeks: [] },
    });
    assert.equal(loaded.loading, false);
    assert.equal(loaded.user.id, 'u1');
    assert.equal(loaded.stats.totalTasks, 1);
    assert.equal(loaded.activity.days.length, 1);
  });

  it('keeps the error on failure', () => {
    const failed = profileReducer(initialProfile, { type: 'profile/loadFailed', error: { message: 'boom' } });
    assert.equal(failed.loading, false);
    assert.equal(failed.error.message, 'boom');
  });
});

describe('admin reducer', () => {
  it('stores users, a card and failures', () => {
    const loaded = adminReducer(initialAdmin, { type: 'admin/loaded', users: [{ id: 'u1' }], total: 1 });
    assert.equal(loaded.users.length, 1);
    assert.equal(loaded.total, 1);

    const card = adminReducer(loaded, { type: 'admin/userLoaded', user: { id: 'u1' } });
    assert.equal(card.user.id, 'u1');

    const failed = adminReducer(card, { type: 'admin/loadFailed', error: { message: 'boom' } });
    assert.equal(failed.error.message, 'boom');

    assert.deepEqual(adminReducer(failed, { type: 'admin/clear' }), initialAdmin);
  });

  it('tracks the admin calendar', () => {
    const started = adminReducer(initialAdmin, { type: 'admin/calendarStarted' });
    assert.equal(started.calendarLoading, true);

    const loaded = adminReducer(started, {
      type: 'admin/calendarLoaded',
      calendar: { date: '2026-11-22', weekDays: [], tasks: [] },
    });
    assert.equal(loaded.calendar.date, '2026-11-22');
    assert.equal(loaded.calendarLoading, false);

    const failed = adminReducer(loaded, { type: 'admin/calendarFailed', error: { message: 'boom' } });
    assert.equal(failed.calendarError.message, 'boom');
    assert.equal(failed.calendarLoading, false);
  });
});

describe('root reducer and store', () => {
  it('routes actions to the right slice', () => {
    const state = rootReducer(undefined, { type: 'auth/setUser', user: { id: 'u1' } });

    assert.equal(state.auth.status, 'authenticated');
    assert.equal(state.day, initialDay);
    assert.equal(state.profile, initialProfile);
    assert.equal(state.admin, initialAdmin);
  });

  it('notifies subscribers and skips no-op actions', () => {
    const store = createStore(rootReducer);
    let calls = 0;
    store.subscribe((state) => {
      calls += 1;
      assert.equal(state.day.date, '2026-11-22');
    });

    store.dispatch({ type: 'day/loaded', day: { date: '2026-11-22' }, weekDays: [], weekEditable: false });
    assert.equal(calls, 1);

    store.dispatch({ type: 'day/unknown' });
    assert.equal(calls, 1);
  });
});

describe('day mutations without reload', () => {
  const dayState = (overrides = {}) => ({
    ...initialDay,
    date: '2026-11-22',
    today: '2026-11-22',
    editable: true,
    tasks: [task('a'), task('b', { status: 'closed', progress: 1 })],
    weeklyGoals: [{ id: 'w1', seriesId: 'sw', week: '2026-W47', title: 'спортзал', status: 'open' }],
    weekDays: [
      { date: '2026-11-21', total: 0, closed: 0, skipped: 0, open: 0, status: 'empty' },
      { date: '2026-11-22', total: 2, closed: 1, skipped: 0, open: 1, status: 'open' },
      { date: '2026-11-23', total: 0, closed: 0, skipped: 0, open: 0, status: 'empty' },
    ],
    summary: { total: 2, closed: 1, skipped: 0, open: 1 },
    isClosed: false,
    ...overrides,
  });

  it('summarizes task statuses', () => {
    assert.deepEqual(summarizeTasks([task('a'), task('b', { status: 'closed' }), task('c', { status: 'skipped' })]), {
      total: 3,
      closed: 1,
      skipped: 1,
      open: 1,
    });
  });

  it('replaces a task and derives summary, seal and the week cell', () => {
    const state = dayReducer(dayState(), {
      type: 'day/taskReplaced',
      task: { ...task('a'), status: 'closed', progress: 1 },
    });

    assert.deepEqual(state.summary, { total: 2, closed: 2, skipped: 0, open: 0 });
    assert.equal(state.isClosed, true);
    assert.deepEqual(state.weekDays[1], {
      date: '2026-11-22',
      total: 2,
      closed: 2,
      skipped: 0,
      open: 0,
      status: 'closed',
    });
    assert.deepEqual(state.weekDays[0], dayState().weekDays[0], 'other days must stay untouched');
  });

  it('removes a task and reopens the day', () => {
    const closedDay = dayState({
      tasks: [task('a', { status: 'closed', progress: 1 })],
      summary: { total: 1, closed: 1, skipped: 0, open: 0 },
      isClosed: true,
    });

    const state = dayReducer(closedDay, { type: 'day/taskRemoved', id: 'a' });

    assert.deepEqual(state.tasks, []);
    assert.deepEqual(state.summary, { total: 0, closed: 0, skipped: 0, open: 0 });
    assert.equal(state.isClosed, false);
    assert.equal(state.weekDays[1].status, 'empty');
  });

  it('replaces the week goal from the API response', () => {
    const state = dayReducer(dayState(), {
      type: 'day/weekGoalReplaced',
      goal: { id: 'w1', seriesId: 'sw', week: '2026-W47', title: 'спортзал', status: 'closed' },
    });

    assert.equal(state.weeklyGoals[0].status, 'closed');
  });

  it('removes a series from the current day', () => {
    const state = dayReducer(
      dayState({
        tasks: [task('a', { seriesId: 's1' }), task('b', { seriesId: 's2', status: 'closed', progress: 1 })],
      }),
      { type: 'day/tasksRemoved', seriesId: 's1', from: '2026-11-22' },
    );

    assert.deepEqual(
      state.tasks.map((item) => item.id),
      ['b'],
    );
    assert.deepEqual(state.summary, { total: 1, closed: 1, skipped: 0, open: 0 });
  });

  it('does not remove a series when the current day is before from', () => {
    const initial = dayState();
    const state = dayReducer(initial, { type: 'day/tasksRemoved', seriesId: 's1', from: '2026-11-23' });
    assert.equal(state, initial);
  });

  it('replaces the week strip and its bounds', () => {
    const nextWeek = [
      { date: '2026-11-23', total: 1, closed: 1, skipped: 0, open: 0, status: 'closed' },
      { date: '2026-11-24', total: 0, closed: 0, skipped: 0, open: 0, status: 'empty' },
    ];
    const state = dayReducer(dayState(), { type: 'day/weekDaysReplaced', weekDays: nextWeek });

    assert.deepEqual(state.weekDays, nextWeek);
    assert.equal(state.weekStart, '2026-11-23');
    assert.equal(state.weekEnd, '2026-11-24');
  });
});
