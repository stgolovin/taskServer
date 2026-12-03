import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, createApi } from '../../public/lib/api.js';

function fakeFetch(respond) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const user = { id: 'u1', username: 'alice', timezone: 'Asia/Saigon', role: 'user' };
const task = { id: 'i1', title: 'зарядка', progress: 1, targetCount: 2, status: 'open' };

describe('api client: me', () => {
  it('reads own profile and statistics', async () => {
    const fetchImpl = fakeFetch(() => json({ data: { user: { id: 'u1' }, stats: { totalTasks: 2 } } }));
    const api = createApi({ fetchImpl });

    const data = await api.me.stats();
    assert.equal(fetchImpl.calls[0].url, '/api/me/stats');
    assert.equal(data.user.id, 'u1');
    assert.equal(data.stats.totalTasks, 2);
  });

  it('reads the dashboard with activity', async () => {
    const fetchImpl = fakeFetch(() =>
      json({ data: { user: { id: 'u1' }, stats: { totalTasks: 2 }, activity: { days: [], weeks: [] } } }),
    );
    const api = createApi({ fetchImpl });

    const data = await api.me.dashboard();
    assert.equal(fetchImpl.calls[0].url, '/api/me/dashboard');
    assert.equal(data.user.id, 'u1');
    assert.deepEqual(data.activity.days, []);
  });
});

describe('api client: auth', () => {
  it('logs in and unwraps the user', async () => {
    const fetchImpl = fakeFetch(() => json({ data: { user } }));
    const api = createApi({ fetchImpl });

    const result = await api.auth.login('alice', 'correct horse');

    assert.deepEqual(result, user);
    assert.equal(fetchImpl.calls[0].url, '/api/auth/login');
    assert.equal(fetchImpl.calls[0].init.method, 'POST');
    assert.equal(fetchImpl.calls[0].init.body, JSON.stringify({ username: 'alice', password: 'correct horse' }));
    assert.equal(fetchImpl.calls[0].init.credentials, 'same-origin');
  });

  it('registers with the chosen time zone', async () => {
    const fetchImpl = fakeFetch(() => json({ data: { user } }, 201));
    const api = createApi({ fetchImpl });

    await api.auth.register('alice', 'correct horse', 'Asia/Saigon');

    assert.equal(
      fetchImpl.calls[0].init.body,
      JSON.stringify({ username: 'alice', password: 'correct horse', timezone: 'Asia/Saigon' }),
    );
  });

  it('reads, updates and logs out the session', async () => {
    const fetchImpl = fakeFetch((url, init) =>
      init.method === 'PATCH'
        ? json({ data: { user: { ...user, timezone: 'Europe/Berlin' } } })
        : json({ data: { user } }),
    );
    const api = createApi({ fetchImpl });

    assert.deepEqual(await api.auth.me(), user);
    assert.equal(fetchImpl.calls[0].url, '/api/auth/me');

    const updated = await api.auth.updateTimezone('Europe/Berlin');
    assert.equal(updated.timezone, 'Europe/Berlin');
    assert.equal(fetchImpl.calls[1].init.method, 'PATCH');
    assert.equal(fetchImpl.calls[1].init.body, JSON.stringify({ timezone: 'Europe/Berlin' }));

    const logoutFetch = fakeFetch(() => ({ ok: true, status: 204, json: async () => ({}) }));
    const logoutApi = createApi({ fetchImpl: logoutFetch });
    assert.equal(await logoutApi.auth.logout(), null);
    assert.equal(logoutFetch.calls[0].url, '/api/auth/logout');
  });

  it('changes the password', async () => {
    const fetchImpl = fakeFetch(() => ({ ok: true, status: 204, json: async () => ({}) }));
    const api = createApi({ fetchImpl });

    await api.auth.changePassword('old pass', 'new password');

    assert.equal(fetchImpl.calls[0].url, '/api/auth/password');
    assert.equal(
      fetchImpl.calls[0].init.body,
      JSON.stringify({ currentPassword: 'old pass', newPassword: 'new password' }),
    );
  });

  it('updates notification settings', async () => {
    const notifications = { enabled: true, summaryTime: '08:00' };
    const fetchImpl = fakeFetch(() => json({ data: { user: { ...user, notifications } } }));
    const api = createApi({ fetchImpl });

    const updated = await api.auth.updateNotifications(notifications);

    assert.deepEqual(updated.notifications, notifications);
    assert.equal(fetchImpl.calls[0].url, '/api/auth/me');
    assert.equal(fetchImpl.calls[0].init.method, 'PATCH');
    assert.equal(fetchImpl.calls[0].init.body, JSON.stringify({ notifications }));
  });
});

describe('api client: push', () => {
  it('reads the config and the subscription list', async () => {
    const fetchImpl = fakeFetch((url) =>
      url.endsWith('/config')
        ? json({ data: { enabled: true, publicKey: 'pub' } })
        : json({ data: [{ id: 'd1', endpoint: 'https://push.example.com/1' }] }),
    );
    const api = createApi({ fetchImpl });

    assert.deepEqual(await api.push.config(), { enabled: true, publicKey: 'pub' });
    assert.equal(fetchImpl.calls[0].url, '/api/push/config');

    const subscriptions = await api.push.subscriptions();
    assert.equal(subscriptions.length, 1);
    assert.equal(fetchImpl.calls[1].url, '/api/push/subscriptions');
  });

  it('creates and deletes a subscription', async () => {
    const fetchImpl = fakeFetch((url, init) =>
      init.method === 'POST' ? json({ data: { id: 'd1' } }, 201) : { ok: true, status: 204, json: async () => ({}) },
    );
    const api = createApi({ fetchImpl });
    const payload = { endpoint: 'https://push.example.com/1', keys: { p256dh: 'p', auth: 'a' } };

    assert.deepEqual(await api.push.subscribe(payload), { id: 'd1' });
    assert.equal(fetchImpl.calls[0].url, '/api/push/subscriptions');
    assert.equal(fetchImpl.calls[0].init.method, 'POST');
    assert.equal(fetchImpl.calls[0].init.body, JSON.stringify(payload));

    assert.equal(await api.push.unsubscribe('d1'), null);
    assert.equal(fetchImpl.calls[1].url, '/api/push/subscriptions/d1');
    assert.equal(fetchImpl.calls[1].init.method, 'DELETE');
  });
});

describe('api client: days', () => {
  it('reads a day and a range', async () => {
    const fetchImpl = fakeFetch((url) =>
      url.includes('from=')
        ? json({ data: [{ date: '2026-11-22', total: 1, status: 'open' }] })
        : json({ data: { date: '2026-11-22', tasks: [task] } }),
    );
    const api = createApi({ fetchImpl });

    const day = await api.days.getDay('2026-11-22');
    assert.equal(day.tasks[0].id, 'i1');
    assert.equal(fetchImpl.calls[0].url, '/api/days/2026-11-22');

    const range = await api.days.getRange('2026-11-16', '2026-11-22');
    assert.equal(range.length, 1);
    assert.equal(fetchImpl.calls[1].url, '/api/days?from=2026-11-16&to=2026-11-22');
  });

  it('creates a task on a date', async () => {
    const fetchImpl = fakeFetch(() => json({ data: { id: 's1' } }, 201));
    const api = createApi({ fetchImpl });

    await api.days.createTask('2026-11-22', {
      title: 'зарядка',
      targetCount: 2,
      recurrence: { type: 'daily' },
    });

    assert.equal(fetchImpl.calls[0].url, '/api/days/2026-11-22/tasks');
    assert.equal(fetchImpl.calls[0].init.method, 'POST');
    assert.equal(
      fetchImpl.calls[0].init.body,
      JSON.stringify({ title: 'зарядка', targetCount: 2, recurrence: { type: 'daily' } }),
    );
  });

  it('changes progress, skips and stops a series', async () => {
    const fetchImpl = fakeFetch((url, init) =>
      init.method === 'DELETE' ? { ok: true, status: 204, json: async () => ({}) } : json({ data: task }),
    );
    const api = createApi({ fetchImpl });

    await api.days.setProgress('i1', -1);
    assert.equal(fetchImpl.calls[0].url, '/api/instances/i1');
    assert.equal(fetchImpl.calls[0].init.body, JSON.stringify({ delta: -1 }));

    await api.days.skip('i1');
    assert.equal(fetchImpl.calls[1].init.body, JSON.stringify({ status: 'skipped' }));

    assert.equal(await api.days.stopSeries('s1'), null);
    assert.equal(fetchImpl.calls[2].init.method, 'DELETE');

    await api.days.stopSeries('s1', '2026-11-24');
    assert.equal(fetchImpl.calls[3].url, '/api/series/s1?from=2026-11-24');

    await api.days.deleteInstance('i1');
    assert.equal(fetchImpl.calls[4].url, '/api/instances/i1');
    assert.equal(fetchImpl.calls[4].init.method, 'DELETE');
  });

  it('unskips a task', async () => {
    const fetchImpl = fakeFetch(() => json({ data: task }));
    const api = createApi({ fetchImpl });

    await api.days.unskip('i1');
    assert.equal(fetchImpl.calls[0].url, '/api/instances/i1');
    assert.equal(fetchImpl.calls[0].init.method, 'PATCH');
    assert.equal(fetchImpl.calls[0].init.body, JSON.stringify({ status: 'open' }));
  });

  it('toggles a weekly goal', async () => {
    const fetchImpl = fakeFetch(() => json({ data: { week: '2026-W47', goals: [] } }));
    const api = createApi({ fetchImpl });

    await api.days.setWeekStatus('w1', 'closed');
    assert.equal(fetchImpl.calls[0].url, '/api/week-instances/w1');
    assert.equal(fetchImpl.calls[0].init.body, JSON.stringify({ status: 'closed' }));
  });
});

describe('api client: admin', () => {
  it('lists users, reads a card and mutates', async () => {
    const fetchImpl = fakeFetch((url, init) => {
      if (url.includes('/api/admin/users/u1') && init.method === 'PATCH') {
        return json({ data: { ...user, status: 'disabled' } });
      }
      if (url.includes('/api/admin/users/u1')) return json({ data: user });
      if (url.includes('/api/admin/users') && init.method === 'POST') return json({ data: { user } }, 201);
      return json({ data: [user], pagination: { total: 1 } });
    });
    const api = createApi({ fetchImpl });

    const list = await api.admin.listUsers({ limit: 5 });
    assert.equal(list.users[0].id, 'u1');
    assert.equal(fetchImpl.calls[0].url, '/api/admin/users?limit=5');

    await api.admin.getUser('u1');
    assert.equal(fetchImpl.calls[1].url, '/api/admin/users/u1');

    await api.admin.createUser('bob', 'correct horse');
    assert.equal(fetchImpl.calls[2].init.body, JSON.stringify({ username: 'bob', password: 'correct horse' }));

    const disabled = await api.admin.setStatus('u1', 'disabled');
    assert.equal(disabled.status, 'disabled');
    assert.equal(fetchImpl.calls[3].init.body, JSON.stringify({ status: 'disabled' }));
  });

  it('reads a user day and week range', async () => {
    const fetchImpl = fakeFetch((url) =>
      url.includes('from=')
        ? json({ data: [{ date: '2026-11-22', status: 'open' }] })
        : json({ data: { date: '2026-11-22', tasks: [] } }),
    );
    const api = createApi({ fetchImpl });

    const day = await api.admin.getUserDay('u1', '2026-11-22');
    assert.equal(day.date, '2026-11-22');
    assert.equal(fetchImpl.calls[0].url, '/api/admin/users/u1/days/2026-11-22');

    const week = await api.admin.getUserDays('u1', '2026-11-16', '2026-11-22');
    assert.equal(week.length, 1);
    assert.equal(fetchImpl.calls[1].url, '/api/admin/users/u1/days?from=2026-11-16&to=2026-11-22');
  });
});

describe('api client: errors', () => {
  it('maps a 401 to an unauthorized ApiError', async () => {
    const fetchImpl = fakeFetch(() => json({ error: { code: 'unauthorized', message: 'Вход' } }, 401));
    const api = createApi({ fetchImpl });

    const error = await api.days.getDay('2026-11-22').catch((caught) => caught);

    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'unauthorized');
    assert.equal(error.status, 401);
  });

  it('keeps validation details', async () => {
    const details = [{ field: 'title', message: 'Укажите название' }];
    const fetchImpl = fakeFetch(() => json({ error: { code: 'validation_error', message: 'bad', details } }, 400));
    const api = createApi({ fetchImpl });

    const error = await api.days.createTask('2026-11-22', {}).catch((caught) => caught);
    assert.deepEqual(error.details, details);
  });

  it('falls back to a generic message when the error body is not JSON', async () => {
    const fetchImpl = fakeFetch(() => ({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError('not json');
      },
    }));
    const api = createApi({ fetchImpl });

    const error = await api.days.getDay('2026-11-22').catch((caught) => caught);
    assert.equal(error.code, 'http_error');
    assert.equal(error.status, 500);
    assert.match(error.message, /500/);
  });

  it('reports network failures instead of throwing raw', async () => {
    const fetchImpl = fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const api = createApi({ fetchImpl });

    const error = await api.days.getDay('2026-11-22').catch((caught) => caught);
    assert.equal(error.code, 'network_error');
    assert.equal(error.status, 0);
  });
});
