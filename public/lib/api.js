/** HTTP client for the task, auth and admin APIs. Sessions live in a cookie. */
export class ApiError extends Error {
  constructor(code, message, { status = 0, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const NETWORK_MESSAGE = 'Сервер не отвечает. Проверьте, что он запущен.';

export function createApi({ basePath = '/api', fetchImpl = globalThis.fetch } = {}) {
  async function request(path, { method = 'GET', body } = {}) {
    const headers = {};
    const init = { method, headers, credentials: 'same-origin' };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchImpl(`${basePath}${path}`, init);
    } catch {
      throw new ApiError('network_error', NETWORK_MESSAGE);
    }

    if (response.status === 204) return null;

    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const problem = payload?.error ?? {};
      throw new ApiError(problem.code ?? 'http_error', problem.message ?? `Ошибка сервера (${response.status}).`, {
        status: response.status,
        details: problem.details,
      });
    }

    return payload;
  }

  const withQuery = (path, params = {}) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) search.set(key, String(value));
    }
    const query = search.toString();
    return query ? `${path}?${query}` : path;
  };

  return {
    me: {
      async stats() {
        return (await request('/me/stats'))?.data ?? null;
      },
      async dashboard() {
        return (await request('/me/dashboard'))?.data ?? null;
      },
    },
    auth: {
      async me() {
        return (await request('/auth/me'))?.data?.user ?? null;
      },
      async login(username, password) {
        return (await request('/auth/login', { method: 'POST', body: { username, password } }))?.data?.user ?? null;
      },
      async register(username, password, timezone) {
        const body = { username, password };
        if (timezone) body.timezone = timezone;
        return (await request('/auth/register', { method: 'POST', body }))?.data?.user ?? null;
      },
      async logout() {
        return request('/auth/logout', { method: 'POST' });
      },
      async changePassword(currentPassword, newPassword) {
        return request('/auth/password', { method: 'POST', body: { currentPassword, newPassword } });
      },
      async updateTimezone(timezone) {
        return (await request('/auth/me', { method: 'PATCH', body: { timezone } }))?.data?.user ?? null;
      },
      async updateNotifications(notifications) {
        return (await request('/auth/me', { method: 'PATCH', body: { notifications } }))?.data?.user ?? null;
      },
    },

    push: {
      async config() {
        return (await request('/push/config'))?.data ?? null;
      },
      async subscriptions() {
        return (await request('/push/subscriptions'))?.data ?? [];
      },
      async subscribe(subscription) {
        return (await request('/push/subscriptions', { method: 'POST', body: subscription }))?.data ?? null;
      },
      async unsubscribe(id) {
        return request(`/push/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' });
      },
    },

    days: {
      async getDay(date) {
        return (await request(`/days/${date}`))?.data ?? null;
      },
      async getRange(from, to) {
        return (await request(withQuery('/days', { from, to })))?.data ?? [];
      },
      async createTask(date, body) {
        return (await request(`/days/${date}/tasks`, { method: 'POST', body }))?.data ?? null;
      },
      async setProgress(id, delta) {
        return (await request(`/instances/${id}`, { method: 'PATCH', body: { delta } }))?.data ?? null;
      },
      async skip(id) {
        return (await request(`/instances/${id}`, { method: 'PATCH', body: { status: 'skipped' } }))?.data ?? null;
      },
      async unskip(id) {
        return (await request(`/instances/${id}`, { method: 'PATCH', body: { status: 'open' } }))?.data ?? null;
      },
      async setWeekStatus(id, status) {
        return (await request(`/week-instances/${id}`, { method: 'PATCH', body: { status } }))?.data ?? null;
      },
      async stopSeries(id, from = null) {
        const query = from ? `?from=${encodeURIComponent(from)}` : '';
        return request(`/series/${id}${query}`, { method: 'DELETE' });
      },
      async updateSeries(id, patch) {
        return (await request(`/series/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }))?.data ?? null;
      },
      async move(id, date) {
        return (await request(`/instances/${id}`, { method: 'PATCH', body: { date } }))?.data ?? null;
      },
      async deleteInstance(id) {
        return request(`/instances/${id}`, { method: 'DELETE' });
      },
    },

    admin: {
      async listUsers({ limit, offset } = {}) {
        const payload = await request(withQuery('/admin/users', { limit, offset }));
        return { users: payload?.data ?? [], pagination: payload?.pagination ?? null };
      },
      async getUser(id) {
        return (await request(`/admin/users/${id}`))?.data ?? null;
      },
      async getUserDay(id, date) {
        return (await request(`/admin/users/${id}/days/${date}`))?.data ?? null;
      },
      async getUserDays(id, from, to) {
        return (await request(withQuery(`/admin/users/${id}/days`, { from, to })))?.data ?? [];
      },
      async createUser(username, password) {
        return (await request('/admin/users', { method: 'POST', body: { username, password } }))?.data?.user ?? null;
      },
      async setStatus(id, status) {
        return (await request(`/admin/users/${id}`, { method: 'PATCH', body: { status } }))?.data ?? null;
      },
    },
  };
}
