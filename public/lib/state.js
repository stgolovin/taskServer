/** Root state: three slices, each with its own pure reducer. */

export const initialAuth = Object.freeze({ status: 'unknown', user: null, error: null, pending: false });

export const initialAdmin = Object.freeze({
  users: [],
  total: 0,
  loading: false,
  error: null,
  user: null,
  calendar: null,
  calendarLoading: false,
  calendarError: null,
});

export const initialProfile = Object.freeze({
  user: null,
  stats: null,
  activity: null,
  series: null,
  loading: false,
  error: null,
});

export const initialDay = Object.freeze({
  date: null,
  today: null,
  editable: false,
  canPlan: false,
  tasks: [],
  weeklyGoals: [],
  summary: { total: 0, closed: 0, skipped: 0, open: 0 },
  isClosed: false,
  weekDays: [],
  weekStart: null,
  weekEnd: null,
  weekEditable: false,
  month: {
    open: false,
    start: null,
    days: [],
    loading: false,
    error: null,
  },
  loading: false,
  error: null,
  errorScope: null,
});

export const initialState = Object.freeze({
  auth: initialAuth,
  day: initialDay,
  profile: initialProfile,
  admin: initialAdmin,
});

export function authReducer(state = initialAuth, action) {
  switch (action.type) {
    case 'auth/pending':
      return { ...state, pending: true, error: null };
    case 'auth/setUser':
      return { status: 'authenticated', user: action.user, error: null, pending: false };
    case 'auth/clear':
      return { ...initialAuth, status: 'anonymous' };
    case 'auth/setError':
      return { ...state, pending: false, error: action.error };
    case 'auth/clearError':
      return { ...state, error: null };
    default:
      return state;
  }
}

export function summarizeTasks(tasks = []) {
  const total = tasks.length;
  const closed = tasks.filter((task) => task.status === 'closed').length;
  const skipped = tasks.filter((task) => task.status === 'skipped').length;
  return { total, closed, skipped, open: total - closed - skipped };
}

function weekStatus(summary) {
  if (summary.total === 0) return 'empty';
  return summary.open === 0 ? 'closed' : 'open';
}

/** Re-derive the day summary and its week-strip cell after a local mutation. */
function deriveDay(state) {
  const summary = summarizeTasks(state.tasks);
  const weekDays = (state.weekDays ?? []).map((day) =>
    day.date === state.date ? { ...day, ...summary, status: weekStatus(summary) } : day,
  );
  return { ...state, summary, isClosed: summary.total > 0 && summary.open === 0, weekDays };
}

export function dayReducer(state = initialDay, action) {
  switch (action.type) {
    case 'day/loadStarted':
      return {
        ...state,
        loading: true,
        error: null,
        errorScope: null,
        month: { ...state.month, open: false, error: null },
      };
    case 'day/loaded':
      return {
        ...state,
        ...action.day,
        weekDays: action.weekDays,
        weekEditable: action.weekEditable,
        weekStart: action.weekDays[0]?.date ?? null,
        weekEnd: action.weekDays[action.weekDays.length - 1]?.date ?? null,
        loading: false,
        error: null,
        errorScope: null,
      };
    case 'day/loadFailed':
      return { ...state, loading: false, error: action.error, errorScope: 'page' };
    case 'day/setError':
      return { ...state, error: action.error, errorScope: action.scope ?? 'page' };
    case 'day/clearError':
      return { ...state, error: null, errorScope: null };
    case 'day/monthLoadStarted':
      return {
        ...state,
        month: { ...state.month, open: true, start: action.start, loading: true, error: null },
      };
    case 'day/monthLoaded':
      return {
        ...state,
        month: {
          ...state.month,
          open: true,
          start: action.start,
          days: action.days,
          loading: false,
          error: null,
        },
      };
    case 'day/monthLoadFailed':
      return {
        ...state,
        month: { ...state.month, open: true, loading: false, error: action.error },
      };
    case 'day/monthClosed':
      return { ...state, month: { ...state.month, open: false, error: null } };
    case 'day/taskReplaced': {
      const task = action.task;
      if (!task?.id || !state.tasks.some((item) => item.id === task.id)) return state;
      return deriveDay({
        ...state,
        tasks: state.tasks.map((item) => (item.id === task.id ? { ...item, ...task } : item)),
      });
    }
    case 'day/taskRemoved': {
      const tasks = state.tasks.filter((item) => item.id !== action.id);
      if (tasks.length === state.tasks.length) return state;
      return deriveDay({ ...state, tasks });
    }
    case 'day/tasksRemoved': {
      if (action.from && state.date < action.from) return state;
      const tasks = state.tasks.filter((item) => item.seriesId !== action.seriesId);
      if (tasks.length === state.tasks.length) return state;
      return deriveDay({ ...state, tasks });
    }
    case 'day/weekGoalReplaced': {
      const goal = action.goal;
      if (!goal?.id || !state.weeklyGoals.some((item) => item.id === goal.id)) return state;
      return { ...state, weeklyGoals: state.weeklyGoals.map((item) => (item.id === goal.id ? goal : item)) };
    }
    case 'day/weekDaysReplaced': {
      const weekDays = action.weekDays ?? [];
      return {
        ...state,
        weekDays,
        weekStart: weekDays[0]?.date ?? null,
        weekEnd: weekDays[weekDays.length - 1]?.date ?? null,
      };
    }
    default:
      return state;
  }
}

export function profileReducer(state = initialProfile, action) {
  switch (action.type) {
    case 'profile/loadStarted':
      return { ...state, loading: true, error: null };
    case 'profile/loaded':
      return {
        ...state,
        loading: false,
        error: null,
        user: action.user,
        stats: action.stats,
        activity: action.activity ?? null,
        series: action.series ?? null,
      };
    case 'profile/loadFailed':
      return { ...state, loading: false, error: action.error };
    default:
      return state;
  }
}

export function adminReducer(state = initialAdmin, action) {
  switch (action.type) {
    case 'admin/loadStarted':
      return { ...state, loading: true, error: null };
    case 'admin/loaded':
      return { ...state, loading: false, error: null, users: action.users, total: action.total };
    case 'admin/loadFailed':
      return { ...state, loading: false, error: action.error };
    case 'admin/userLoaded':
      return { ...state, loading: false, error: null, user: action.user };
    case 'admin/calendarStarted':
      return { ...state, calendarLoading: true, calendarError: null };
    case 'admin/calendarLoaded':
      return { ...state, calendarLoading: false, calendarError: null, calendar: action.calendar };
    case 'admin/calendarFailed':
      return { ...state, calendarLoading: false, calendarError: action.error };
    case 'admin/clear':
      return { ...initialAdmin };
    default:
      return state;
  }
}

export function rootReducer(state = initialState, action) {
  const auth = authReducer(state.auth, action);
  const day = dayReducer(state.day, action);
  const profile = profileReducer(state.profile, action);
  const admin = adminReducer(state.admin, action);

  if (auth === state.auth && day === state.day && profile === state.profile && admin === state.admin) return state;
  return { auth, day, profile, admin };
}

export function createStore(reduce, initial = initialState) {
  let state = initial;
  const listeners = new Set();

  return {
    getState: () => state,
    dispatch(action) {
      const next = reduce(state, action);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
