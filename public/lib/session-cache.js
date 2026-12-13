/**
 * Cached public user for a fast first paint. Only display fields are stored:
 * no tokens, hashes or anything that could authenticate.
 */
export const CACHE_KEY = 'tasks:user:v1';

function storage(win) {
  try {
    return win?.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (typeof value.id !== 'string' || typeof value.username !== 'string' || typeof value.role !== 'string') {
    return null;
  }

  const notifications = value.notifications && typeof value.notifications === 'object' ? value.notifications : {};
  return {
    id: value.id,
    username: value.username,
    timezone: typeof value.timezone === 'string' ? value.timezone : 'UTC',
    role: value.role,
    status: typeof value.status === 'string' ? value.status : 'active',
    notifications: {
      enabled: notifications.enabled === true,
      summaryTime: typeof notifications.summaryTime === 'string' ? notifications.summaryTime : '09:00',
    },
  };
}

export function readUser(win) {
  const store = storage(win);
  if (!store) return null;

  try {
    const raw = store.getItem(CACHE_KEY);
    return raw ? normalize(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeUser(win, user) {
  const store = storage(win);
  if (!store || !user) return;

  try {
    const safe = normalize(user);
    if (safe) store.setItem(CACHE_KEY, JSON.stringify(safe));
  } catch {
    // Cache is an enhancement; quota/private-mode failures must not break the app.
  }
}

export function clearUser(win) {
  const store = storage(win);
  if (!store) return;
  try {
    store.removeItem(CACHE_KEY);
  } catch {
    // Nothing to do — the cache simply stays for this session.
  }
}
