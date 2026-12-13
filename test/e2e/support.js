import { expect } from '@playwright/test';
import { addDays } from '../../public/lib/dates.js';
import { makeActivity, makeSeriesStats, regularUser } from '../helpers/fake-api.js';
import {
  ADMIN_TARGET_ID,
  makeAdminTargetUser,
  makeAdminUsers,
  makeDayFixture,
  makeWeek,
  selfStats,
  TODAY,
} from './fixtures.js';

const apiByPage = new WeakMap();

function json(route, status, payload) {
  return route.fulfill({ status, json: payload });
}

/**
 * Stubs every API call the SPA can make. Geometry tests must not depend on
 * Mongo, auth or the real clock; unknown calls fail the test.
 */
export async function mockApi(page, scenario = {}) {
  // Layout scenarios swap mocked users in one context; the app's cached-user
  // fast path would briefly apply the previous role to route guards.
  await page.addInitScript(() => {
    try {
      window.localStorage.clear();
    } catch {
      // Storage can be unavailable; the mock scenarios do not depend on it.
    }
  });
  const user = scenario.user === undefined ? regularUser : scenario.user;
  const day = scenario.day ?? makeDayFixture();
  const week = scenario.week ?? makeWeek();
  const adminUsers = scenario.adminUsers ?? makeAdminUsers();
  const adminDay = scenario.adminDay ?? makeDayFixture({ editable: false, readOnly: true });
  const state = { unhandled: [] };
  const createTaskError = scenario.createTaskError ?? null;
  let createTaskAttempts = 0;

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (method === 'POST' && /^\/api\/days\/\d{4}-\d{2}-\d{2}\/tasks$/.test(path)) {
      createTaskAttempts += 1;
      if (createTaskError && createTaskAttempts <= (createTaskError.attempts ?? 1)) {
        return json(route, createTaskError.status ?? 500, {
          error: {
            code: createTaskError.code ?? 'internal_error',
            message: createTaskError.message ?? 'Не добавилось',
          },
        });
      }
      return json(route, 201, { data: { id: 'created' } });
    }

    if (method === 'GET' && path === '/api/auth/me') {
      if (!user) {
        return json(route, 401, { error: { code: 'unauthorized', message: 'Вход' } });
      }
      return json(route, 200, { data: { user } });
    }

    if (method === 'GET' && path === '/api/push/config') {
      return json(route, 200, { data: { enabled: true, publicKey: 'test-public-key' } });
    }

    if (method === 'GET' && path === '/api/push/subscriptions') {
      return json(route, 200, { data: [] });
    }

    if (method === 'GET' && path === '/api/days') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if (!from || !to) return json(route, 200, { data: week });
      const byDate = new Map(week.map((item) => [item.date, item]));
      const days = [];
      for (let date = from; date <= to; date = addDays(date, 1)) {
        days.push(byDate.get(date) ?? { date, total: 0, closed: 0, skipped: 0, open: 0, status: 'empty' });
      }
      return json(route, 200, { data: days });
    }

    const dayMatch = path.match(/^\/api\/days\/(\d{4}-\d{2}-\d{2})$/);
    if (method === 'GET' && dayMatch) {
      const date = dayMatch[1];
      return json(route, 200, {
        data: {
          ...day,
          date,
          today: TODAY,
          editable: date === TODAY,
          canPlan: date >= TODAY,
        },
      });
    }

    if (method === 'GET' && path === '/api/me/stats') {
      return json(route, 200, { data: { user, stats: { ...selfStats } } });
    }

    if (method === 'GET' && path === '/api/me/dashboard') {
      return json(route, 200, {
        data: { user, stats: { ...selfStats }, activity: makeActivity(), series: makeSeriesStats() },
      });
    }

    if (method === 'GET' && path === '/api/admin/users') {
      return json(route, 200, { data: adminUsers, pagination: { total: adminUsers.length } });
    }

    const adminDayMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/days\/(\d{4}-\d{2}-\d{2})$/);
    if (method === 'GET' && adminDayMatch) {
      return json(route, 200, {
        data: { ...adminDay, date: adminDayMatch[2], editable: false, readOnly: true },
      });
    }

    const adminDaysMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/days$/);
    if (method === 'GET' && adminDaysMatch) {
      return json(route, 200, { data: week });
    }

    const adminUserMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (method === 'GET' && adminUserMatch) {
      const found = adminUsers.find((item) => String(item.id) === adminUserMatch[1]);
      return json(route, 200, { data: found ?? makeAdminTargetUser({ id: adminUserMatch[1] }) });
    }

    state.unhandled.push(`${method} ${path}`);
    return json(route, 404, { error: { code: 'not_found', message: 'not found' } });
  });

  apiByPage.set(page, state);
  return state;
}

export async function openPage(page, path, scenario = {}) {
  const api = await mockApi(page, scenario);
  await page.clock.setFixedTime(new Date('2026-11-25T12:00:00+07:00'));
  await page.goto(path);
  return api;
}

export async function openDay(page, scenario = {}) {
  const api = await openPage(page, '/', scenario);
  await expect(page.locator('#day-list .task').first()).toBeVisible();
  return api;
}

export async function openLogin(page) {
  const api = await openPage(page, '/login', { user: null });
  await expect(page.locator('#auth-form')).toBeVisible();
  return api;
}

export async function openProfile(page, scenario = {}) {
  const api = await openPage(page, '/profile', scenario);
  await expect(page.locator('#password-form')).toBeVisible();
  return api;
}

export async function openAdmin(page, scenario = {}) {
  const adminUsers = scenario.adminUsers ?? makeAdminUsers();
  const api = await openPage(page, '/admin', { user: adminUsers[0], adminUsers, ...scenario });
  await expect(page.locator('.admin-list')).toBeVisible();
  return api;
}

export async function openAdminUser(page, scenario = {}) {
  const adminUsers = scenario.adminUsers ?? makeAdminUsers();
  const api = await openPage(page, `/admin/users/${ADMIN_TARGET_ID}`, {
    user: adminUsers[0],
    adminUsers,
    ...scenario,
  });
  await expect(page.locator('.detail-title')).toBeVisible();
  return api;
}

export async function expectNoHorizontalOverflow(page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, 'page must not scroll horizontally').toBeLessThanOrEqual(innerWidth + 1);
}

export async function expectTapTarget(locator, minimum = 44) {
  const box = await locator.boundingBox();
  expect(box, 'tap target must have a box').not.toBeNull();
  expect(box.width, 'tap target width').toBeGreaterThanOrEqual(minimum);
  expect(box.height, 'tap target height').toBeGreaterThanOrEqual(minimum);
}

export async function fontSize(locator) {
  return locator.evaluate((element) => getComputedStyle(element).fontSize);
}

export function assertClean(page) {
  const state = apiByPage.get(page);
  if (!state) return;
  expect(state.unhandled, 'all API calls must be stubbed').toEqual([]);
}

export async function openAddForm(page, scenario = {}) {
  const api = await openDay(page, scenario);
  await page.locator('#add-task-toggle').click();
  await expect(page.locator('#add-task')).toBeVisible();
  await page.locator('#add-repeat').selectOption('every_n_days');
  await expect(page.locator('#add-interval')).toBeVisible();
  await expect(page.locator('#add-end-date')).toBeVisible();
  return api;
}

export async function fieldBoxes(page) {
  return page.locator('#add-task .form-field:visible').evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        text: element.textContent.trim().slice(0, 30),
      };
    }),
  );
}

export async function openSelf(page, scenario = {}) {
  const api = await openPage(page, `/users/${regularUser.id}`, scenario);
  await expect(page.locator('.self-profile .detail-title')).toBeVisible();
  return api;
}

export async function openRegister(page) {
  const api = await openPage(page, '/register', { user: null });
  await expect(page.locator('#auth-form')).toBeVisible();
  return api;
}

export async function openFutureDay(page, scenario = {}) {
  const api = await openPage(page, '/day/2026-11-26', scenario);
  await expect(page.locator('#day-list .task').first()).toBeVisible();
  return api;
}
