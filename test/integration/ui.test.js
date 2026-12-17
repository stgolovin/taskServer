import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../../public/lib/api.js';
import { mountApp } from '../../public/app.js';
import { createDayScreen } from '../../public/screens/day.js';
import { fire, flush, flushUntil, loadPage } from '../helpers/dom.js';
import { adminUser, createFakeApi, ISO, makeDay, regularUser, weekDays } from '../helpers/fake-api.js';

let activeApi = null;

async function settle() {
  if (activeApi) await flushUntil(() => activeApi.pending() === 0);
  await flush();
  if (activeApi) await flushUntil(() => activeApi.pending() === 0);
}

async function mount({ api, url = 'http://localhost/day/2026-11-22', now, prepare } = {}) {
  activeApi = api;
  const { doc, window } = loadPage(url);
  if (prepare) prepare(window);
  const app = mountApp({ document: doc, window, api, ...(now ? { now } : {}) });
  await settle();
  return { doc, window, app };
}

const submit = (doc, selector) => fire(doc.querySelector(selector), 'submit');

function makePushSubscription(endpoint = 'https://push.example.com/device') {
  return {
    endpoint,
    toJSON() {
      return { endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } };
    },
    async unsubscribe() {},
  };
}

/** Installs fake Service Worker / Push / Notification APIs on a jsdom window. */
function installPush(
  window,
  { permission = 'granted', subscription = null, ios = false, standalone = false, requestPermission = null } = {},
) {
  let current = subscription;
  const registration = {
    pushManager: {
      async getSubscription() {
        return current;
      },
      async subscribe() {
        current = makePushSubscription();
        return current;
      },
    },
  };

  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: async () => registration,
      getRegistration: async () => registration,
      ready: Promise.resolve(registration),
    },
  });
  Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: {
      permission,
      requestPermission: async () => (requestPermission ? requestPermission() : permission),
    },
  });

  if (ios) {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
  }
  Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: standalone });
  return registration;
}

describe('auth screens', () => {
  it('sends anonymous visitors to login', async () => {
    const api = createFakeApi({ user: null });
    const { doc, window } = await mount({ api });

    assert.equal(window.location.pathname, '/login');
    assert.equal(api.calls.me, 1);
    assert.equal(doc.getElementById('auth-view').hidden, false);
    assert.equal(doc.getElementById('day-view').hidden, true);
  });

  it('logs in and opens the day screen', async () => {
    const api = createFakeApi({ user: null });
    const { doc, window } = await mount({ api, url: 'http://localhost/login' });

    doc.getElementById('auth-username').value = 'alice';
    doc.getElementById('auth-password').value = 'correct horse';
    submit(doc, '#auth-form');
    await settle();

    assert.deepEqual(api.calls.login, [['alice', 'correct horse']]);
    assert.equal(window.location.pathname, '/');
    assert.equal(doc.getElementById('day-view').hidden, false);
    assert.equal(api.calls.day.length, 1);
    assert.equal(doc.getElementById('user-nav').hidden, false);
    assert.equal(doc.getElementById('nav-username'), null);
  });

  it('shows a login error', async () => {
    const api = createFakeApi({
      user: null,
      failures: { login: new ApiError('unauthorized', 'Неверный логин или пароль', { status: 401 }) },
    });
    const { doc, window } = await mount({ api, url: 'http://localhost/login' });

    doc.getElementById('auth-username').value = 'alice';
    doc.getElementById('auth-password').value = 'nope';
    submit(doc, '#auth-form');
    await settle();

    assert.equal(window.location.pathname, '/login');
    assert.match(doc.getElementById('auth-error').textContent, /Неверный логин/);
  });

  it('registers with the chosen time zone', async () => {
    const api = createFakeApi({ user: null });
    const { doc, window } = await mount({ api, url: 'http://localhost/register' });

    doc.getElementById('auth-username').value = 'newbie';
    doc.getElementById('auth-password').value = 'correct horse';
    doc.getElementById('auth-password-confirm').value = 'correct horse';
    doc.getElementById('auth-timezone').value = 'Asia/Saigon';
    submit(doc, '#auth-form');
    await settle();

    assert.deepEqual(api.calls.register, [['newbie', 'correct horse', 'Asia/Saigon']]);
    assert.equal(window.location.pathname, '/');
  });

  it('rejects registration when the passwords do not match', async () => {
    const api = createFakeApi({ user: null });
    const { doc, window } = await mount({ api, url: 'http://localhost/register' });

    doc.getElementById('auth-username').value = 'newbie';
    doc.getElementById('auth-password').value = 'correct horse';
    doc.getElementById('auth-password-confirm').value = 'correct horse!';
    submit(doc, '#auth-form');
    await settle();

    assert.equal(api.calls.register.length, 0);
    assert.equal(window.location.pathname, '/register');
    assert.match(doc.getElementById('auth-error').textContent, /не совпадают/);
  });

  it('keeps the login hint but drops the registration admin hint', async () => {
    const loginApi = createFakeApi({ user: null });
    const login = await mount({ api: loginApi, url: 'http://localhost/login' });
    assert.match(login.doc.querySelector('#auth-view .hint').textContent, /Войдите/);

    const registerApi = createFakeApi({ user: null });
    const register = await mount({ api: registerApi, url: 'http://localhost/register' });
    assert.equal(register.doc.querySelector('#auth-view .hint'), null);
  });

  it('reveals the login password with the eye toggle', async () => {
    const api = createFakeApi({ user: null });
    const { doc } = await mount({ api, url: 'http://localhost/login' });

    const input = doc.getElementById('auth-password');
    const toggle = doc.querySelector('#auth-form .password-toggle');
    assert.ok(toggle, 'login form must have a password toggle');
    assert.equal(input.type, 'password');

    toggle.click();
    assert.equal(input.type, 'text');
    assert.equal(toggle.getAttribute('aria-label'), 'Скрыть пароль');

    toggle.click();
    assert.equal(input.type, 'password');
  });
});

describe('day screen', () => {
  it('renders the week strip, date and counter', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    assert.equal(doc.querySelectorAll('.week-day').length, 7);
    assert.match(doc.getElementById('day-title').textContent, /22 ноября/);
    assert.equal(doc.querySelector('.week-day.is-selected').getAttribute('aria-current'), 'date');
    assert.equal(doc.querySelector('.task-progress-label').textContent, '1 из 2');
    assert.equal(doc.getElementById('day-state').textContent, 'осталось 1');
  });

  it('increments and decrements the counter', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    doc.querySelector('[data-action=progress][data-delta="1"]').click();
    await settle();

    assert.deepEqual(api.calls.progress, [['i1', 1]]);
    assert.equal(doc.getElementById('day-state').textContent, 'день закрыт');

    doc.querySelector('[data-action=progress][data-delta="-1"]').click();
    await settle();
    assert.deepEqual(api.calls.progress[1], ['i1', -1]);
  });

  it('skips a task', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const skip = doc.querySelector('[data-action=skip]');
    assert.equal(skip.textContent, '→');
    assert.equal(skip.title, 'пропустить задание');
    assert.equal(skip.getAttribute('aria-label'), 'пропустить задание');

    skip.click();
    await settle();

    assert.deepEqual(api.calls.skip, ['i1']);
    assert.ok(doc.querySelector('.task.is-skipped'));
  });

  it('moves an open task through the inline date control', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const move = doc.querySelector('[data-action=move-request]');
    assert.equal(move.textContent, '↗');
    assert.equal(move.title, 'перенести задание');
    assert.equal(move.getAttribute('aria-label'), 'перенести задание');

    move.click();
    const form = doc.querySelector('[data-move-form]');
    assert.ok(form);
    assert.equal(form.querySelector('input[type=date]').min, '2026-11-22');

    form.querySelector('input[type=date]').value = '2026-11-25';
    fire(form, 'submit');
    await settle();

    assert.deepEqual(api.calls.move, [['i1', '2026-11-25']]);
    assert.equal(doc.querySelector('#day-list .task'), null);
  });

  it('cancels the move form without calling the API', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    doc.querySelector('[data-action=move-request]').click();
    doc.querySelector('[data-action=cancel-move]').click();

    assert.equal(doc.querySelector('[data-move-form]'), null);
    assert.deepEqual(api.calls.move, []);
  });

  it('shows a move API error', async () => {
    const api = createFakeApi({
      failures: { move: new ApiError('target_occupied', 'На этот день уже есть задание', { status: 409 }) },
    });
    const { doc } = await mount({ api });

    doc.querySelector('[data-action=move-request]').click();
    const form = doc.querySelector('[data-move-form]');
    form.querySelector('input[type=date]').value = '2026-11-25';
    fire(form, 'submit');
    await settle();

    assert.match(doc.getElementById('day-status').textContent, /уже есть задание/);
  });

  it('explains the circle action with a tooltip', async () => {
    const api = createFakeApi({
      day: makeDay({
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'зарядка',
            progress: 0,
            targetCount: 1,
            status: 'open',
            completedAt: null,
          },
        ],
        summary: { total: 1, closed: 0, skipped: 0, open: 1 },
      }),
    });
    const { doc } = await mount({ api });

    const circle = doc.querySelector('[data-action=toggle]');
    assert.equal(circle.title, 'отметить выполненным');

    circle.click();
    await settle();

    const done = doc.querySelector('[data-action=toggle]');
    assert.equal(done.title, 'выполнено');
    assert.ok(done.classList.contains('done'));
  });

  it('stamps the day seal when the day becomes closed', async () => {
    const api = createFakeApi({ day: makeDay() });
    const { doc } = await mount({ api });

    assert.ok(doc.getElementById('day-seal').hidden);

    doc.querySelector('[data-action=progress][data-delta="1"]').click();
    await settle();

    const seal = doc.getElementById('day-seal');
    assert.equal(seal.hidden, false);
    assert.ok(seal.classList.contains('is-visible'));
    assert.match(seal.textContent, /день закрыт/);
  });

  it('does not stamp when the day is closed by skipping', async () => {
    const api = createFakeApi({
      day: makeDay({
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'зарядка',
            progress: 0,
            targetCount: 1,
            status: 'open',
            completedAt: null,
          },
        ],
        summary: { total: 1, closed: 0, skipped: 0, open: 1 },
      }),
    });
    const { doc } = await mount({ api });

    doc.querySelector('[data-action=skip]').click();
    await settle();

    const day = doc.getElementById('day-state');
    assert.match(day.textContent, /день закрыт/);
    assert.ok(doc.getElementById('day-seal').hidden);
  });

  it('does not stamp an already closed day on load', async () => {
    const api = createFakeApi({
      day: makeDay({
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'зарядка',
            progress: 2,
            targetCount: 2,
            status: 'closed',
            completedAt: ISO,
          },
        ],
        summary: { total: 1, closed: 1, skipped: 0, open: 0 },
        isClosed: true,
      }),
    });
    const { doc } = await mount({ api });

    assert.ok(doc.getElementById('day-seal').hidden);
  });

  it("deletes today's task after choosing the scope", async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const remove = doc.querySelector('[data-action=delete-request]');
    assert.equal(remove.textContent, '×');
    assert.equal(remove.title, 'удалить задание');
    assert.equal(remove.getAttribute('aria-label'), 'удалить задание');

    remove.click();
    assert.match(doc.querySelector('[data-action=delete-instance]').textContent, /Только сегодня/);
    assert.match(doc.querySelector('[data-action=stop-series-from]').textContent, /Вся серия/);

    doc.querySelector('[data-action=delete-instance]').click();
    await settle();

    assert.deepEqual(api.calls.deleteInstance, ['i1']);
    assert.equal(doc.querySelector('#day-list .task'), null);
  });

  it('stops the series from today and removes the task', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    doc.querySelector('[data-action=delete-request]').click();
    doc.querySelector('[data-action=stop-series-from]').click();
    await settle();

    assert.deepEqual(api.calls.stopSeriesFrom, [['s1', '2026-11-22']]);
    assert.equal(doc.querySelector('#day-list .task'), null);
  });

  it('keeps the add form collapsed until toggled', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const form = doc.getElementById('add-task');
    const toggle = doc.getElementById('add-task-toggle');

    assert.ok(form.hidden);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');

    toggle.click();
    assert.equal(form.hidden, false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement, doc.getElementById('add-title'));

    fire(form, 'keydown', { key: 'Escape' });
    assert.ok(form.hidden);
    assert.equal(doc.activeElement, toggle);
  });

  it('collapses the form after adding and when the date changes', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc, app } = await mount({ api });

    doc.getElementById('add-task-toggle').click();
    doc.getElementById('add-title').value = 'зарядка';
    submit(doc, '#add-task');
    await settle();

    const form = doc.getElementById('add-task');
    assert.ok(form.hidden);
    assert.equal(doc.getElementById('add-task-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(doc.getElementById('add-title').value, '');

    doc.getElementById('add-task-toggle').click();
    await app.navigate('/day/2026-11-23');
    await settle();
    assert.ok(doc.getElementById('add-task').hidden);
  });

  it('creates tasks with repetition rules', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'зарядка';
    doc.getElementById('add-target').value = '2';
    doc.getElementById('add-repeat').value = 'daily';
    fire(doc.getElementById('add-repeat'), 'change');
    submit(doc, '#add-task');
    await settle();

    assert.deepEqual(api.calls.create[0].body, {
      title: 'зарядка',
      targetCount: 2,
      recurrence: { type: 'daily' },
    });
    assert.equal(doc.querySelectorAll('#day-list .task').length, 1);
  });

  it('creates a multi-weekday series from the chips', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'спорт';
    const repeat = doc.getElementById('add-repeat');
    repeat.value = 'weekly';
    fire(repeat, 'change');

    const chips = doc.querySelectorAll('.weekday-chip');
    assert.equal(chips.length, 7);
    assert.equal(chips[6].getAttribute('aria-pressed'), 'true'); // 2026-11-22 is Sunday
    chips[6].click();
    chips[0].click();
    chips[2].click();
    submit(doc, '#add-task');
    await settle();

    assert.deepEqual(api.calls.create[0].body.recurrence, { type: 'weekly_days', weekdays: [0, 2] });
  });

  it('keeps the legacy weekly type for a single selected weekday', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'бассейн';
    const repeat = doc.getElementById('add-repeat');
    repeat.value = 'weekly';
    fire(repeat, 'change');

    const chips = doc.querySelectorAll('.weekday-chip');
    chips[6].click();
    chips[0].click();
    submit(doc, '#add-task');
    await settle();

    assert.deepEqual(api.calls.create[0].body.recurrence, { type: 'weekly', weekday: 0 });
  });

  it('requires at least one weekday for a weekly series', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    const repeat = doc.getElementById('add-repeat');
    repeat.value = 'weekly';
    fire(repeat, 'change');
    for (const chip of doc.querySelectorAll('.weekday-chip')) {
      if (chip.getAttribute('aria-pressed') === 'true') chip.click();
    }
    submit(doc, '#add-task');
    await settle();

    assert.equal(api.calls.create.length, 0);
    assert.equal(doc.getElementById('add-task-error').hidden, false);
    assert.match(doc.getElementById('add-task-error').textContent, /день недели/);
  });

  it('creates tasks with a normalised reminder time', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'почистить зубы';
    doc.getElementById('add-reminder').value = '8:30';
    submit(doc, '#add-task');
    await settle();

    assert.equal(api.calls.create[0].body.reminderTime, '08:30');
    assert.match(doc.querySelector('#day-list .task-reminder').textContent, /08:30/);
  });

  it('creates tasks with a time of day', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'зарядка';
    doc.getElementById('add-time-of-day').value = 'morning';
    submit(doc, '#add-task');
    await settle();

    assert.equal(api.calls.create[0].body.timeOfDay, 'morning');
  });

  it('creates tasks with a note and shows it on the row', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'чтение';
    doc.getElementById('add-note').value = '  читать перед сном  ';
    submit(doc, '#add-task');
    await settle();

    assert.equal(api.calls.create[0].body.note, 'читать перед сном');
    assert.match(doc.querySelector('#day-list .task-note').textContent, /читать перед сном/);
  });

  it('prefills the form from a template', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    const templates = doc.querySelectorAll('.template-chip');
    assert.equal(templates.length, 5);
    templates[0].click();

    assert.equal(doc.getElementById('add-title').value, 'Читать 20 минут');
    assert.equal(doc.getElementById('add-target').value, '1');
    assert.equal(doc.getElementById('add-repeat').value, 'daily');
    assert.equal(doc.getElementById('add-time-of-day').value, 'evening');

    submit(doc, '#add-task');
    await settle();
    assert.equal(api.calls.create[0].body.title, 'Читать 20 минут');
    assert.equal(api.calls.create[0].body.timeOfDay, 'evening');
  });

  it('groups day tasks by time of day', async () => {
    const day = makeDay({
      tasks: [
        {
          id: 'i1',
          seriesId: 's1',
          title: 'зарядка',
          progress: 0,
          targetCount: 1,
          status: 'open',
          timeOfDay: 'morning',
        },
        { id: 'i2', seriesId: 's2', title: 'отчёт', progress: 0, targetCount: 1, status: 'open', timeOfDay: 'day' },
        { id: 'i3', seriesId: 's3', title: 'позвонить', progress: 0, targetCount: 1, status: 'open', timeOfDay: null },
      ],
      summary: { total: 3, closed: 0, skipped: 0, open: 3 },
    });
    const api = createFakeApi({ day });
    const { doc } = await mount({ api });

    assert.deepEqual(
      [...doc.querySelectorAll('#day-list .task-group-title')].map((node) => node.textContent),
      ['Утро', 'День', 'Без времени'],
    );
    assert.equal(doc.querySelectorAll('#day-list .task').length, 3);
  });

  it('keeps the flat list when no task has a time of day', async () => {
    const api = createFakeApi({ day: makeDay() });
    const { doc } = await mount({ api });

    assert.equal(doc.querySelector('#day-list .task-group'), null);
  });

  it('orders task actions as edit, skip, move, delete', async () => {
    const api = createFakeApi({ day: makeDay() });
    const { doc } = await mount({ api });

    const actions = [...doc.querySelectorAll('#day-list .task .actions [data-action]')].map(
      (node) => node.dataset.action,
    );
    assert.deepEqual(actions, ['edit-request', 'skip', 'move-request', 'delete-request']);
  });

  it('rejects an invalid reminder time in the add form', async () => {
    const api = createFakeApi({ day: makeDay({ tasks: [] }) });
    const { doc } = await mount({ api });

    doc.getElementById('add-title').value = 'почистить зубы';
    doc.getElementById('add-reminder').value = '25:00';
    submit(doc, '#add-task');
    await settle();

    assert.equal(api.calls.create.length, 0);
    assert.equal(doc.getElementById('add-task-error').hidden, false);
    assert.match(doc.getElementById('add-task-error').textContent, /ЧЧ:ММ/);
  });

  it('shows an active reminder badge on the task row', async () => {
    const day = makeDay();
    day.tasks[0].reminderTime = '08:30';
    const api = createFakeApi({ day });
    const { doc } = await mount({ api });

    const badge = doc.querySelector('#day-list .task-reminder');
    assert.ok(badge, 'reminder badge must be rendered');
    assert.match(badge.textContent, /08:30/);
    assert.equal(badge.title, 'Напоминание в 08:30');
  });

  it('edits a series inline from the task row', async () => {
    const api = createFakeApi({ day: makeDay() });
    const { doc } = await mount({ api });

    doc.querySelector('[data-action="edit-request"]').click();
    const form = doc.querySelector('form[data-edit-form]');
    assert.ok(form, 'inline edit form must open');
    assert.equal(form.querySelector('[name=title]').value, 'почистить зубы');

    form.querySelector('[name=title]').value = 'новое имя';
    form.querySelector('[name=target]').value = '3';
    form.querySelector('[name=reminder]').value = '7:05';
    form.querySelector('[name=timeOfDay]').value = 'evening';
    form.querySelector('[name=note]').value = 'новая заметка';
    fire(form, 'submit');
    await settle();

    assert.deepEqual(api.calls.updateSeries, [
      [
        's1',
        {
          title: 'новое имя',
          targetCount: 3,
          reminderTime: '07:05',
          timeOfDay: 'evening',
          note: 'новая заметка',
        },
      ],
    ]);
    assert.match(doc.getElementById('day-list').textContent, /новое имя/);
    assert.match(doc.querySelector('#day-list .task-reminder').textContent, /07:05/);
    assert.match(doc.querySelector('#day-list .task-note').textContent, /новая заметка/);
    assert.deepEqual(
      [...doc.querySelectorAll('#day-list .task-group-title')].map((node) => node.textContent),
      ['Вечер'],
    );
    assert.equal(doc.querySelector('form[data-edit-form]'), null);
  });

  it('rejects an invalid reminder time in the inline editor', async () => {
    const api = createFakeApi({ day: makeDay() });
    const { doc } = await mount({ api });

    doc.querySelector('[data-action="edit-request"]').click();
    const form = doc.querySelector('form[data-edit-form]');
    form.querySelector('[name=reminder]').value = '99:99';
    fire(form, 'submit');
    await settle();

    assert.equal(api.calls.updateSeries.length, 0);
    const error = doc.querySelector('form[data-edit-form] .form-error');
    assert.ok(error, 'inline edit error must be shown');
    assert.match(error.textContent, /ЧЧ:ММ/);
  });

  it('cancels the inline series editor', async () => {
    const api = createFakeApi({ day: makeDay() });
    const { doc } = await mount({ api });

    doc.querySelector('[data-action="edit-request"]').click();
    doc.querySelector('[data-action="cancel-edit"]').click();

    assert.equal(doc.querySelector('form[data-edit-form]'), null);
    assert.equal(api.calls.updateSeries.length, 0);
  });

  it('keeps days older than yesterday read-only', async () => {
    const api = createFakeApi({
      day: makeDay({ date: '2026-11-20', editable: false }),
      week: weekDays(),
    });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-20' });

    assert.match(doc.getElementById('day-title').textContent, /20 ноября/);
    assert.equal(doc.getElementById('past-note').hidden, false);
    assert.equal(doc.getElementById('add-task-wrap').hidden, true);
    assert.equal(doc.querySelector('#day-list [data-action]'), null);
  });

  it('allows editing yesterday and unskipping', async () => {
    const api = createFakeApi({
      day: makeDay({
        date: '2026-11-21',
        tasks: [{ id: 'i1', seriesId: 's1', title: 'вчерашнее', progress: 0, targetCount: 1, status: 'skipped' }],
        summary: { total: 1, closed: 0, skipped: 1, open: 0 },
      }),
    });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-21' });

    assert.match(doc.getElementById('past-note').textContent, /Вчерашний день/);
    assert.equal(doc.getElementById('past-note').hidden, false);
    assert.equal(doc.getElementById('add-task-wrap').hidden, true);

    assert.equal(doc.querySelector('[data-action=move-request]'), null);
    const unskip = doc.querySelector('[data-action=unskip]');
    assert.ok(unskip, 'skipped task can be restored yesterday');
    unskip.click();
    await settle();

    assert.deepEqual(api.calls.unskip, ['i1']);
  });

  it('allows planning future days without marking them', async () => {
    const api = createFakeApi({ day: makeDay({ date: '2026-11-23', editable: false }) });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-23' });

    assert.equal(doc.getElementById('past-note').hidden, true);
    assert.equal(doc.getElementById('add-task-wrap').hidden, false);
    assert.ok(doc.querySelector('#day-list [data-action=delete-request]'));
    assert.equal(doc.querySelector('#day-list [data-action=progress]'), null);
    assert.ok(doc.querySelector('#day-list [data-action=move-request]'));
    assert.ok(doc.getElementById('add-title'));
  });

  it('deletes a future occurrence after choosing the scope', async () => {
    const api = createFakeApi({
      day: makeDay({
        date: '2026-11-23',
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'зарядка',
            progress: 0,
            targetCount: 1,
            status: 'open',
            recurrenceType: 'daily',
          },
        ],
      }),
    });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-23' });

    const request = doc.querySelector('[data-action=delete-request]');
    assert.equal(request.title, 'удалить задание');
    request.click();

    assert.ok(doc.querySelector('[data-action=delete-instance]'));
    assert.match(doc.querySelector('[data-action=delete-instance]').textContent, /Только этот день/);
    assert.match(doc.querySelector('[data-action=stop-series-from]').textContent, /Вся серия/);

    doc.querySelector('[data-action=delete-instance]').click();
    await settle();

    assert.deepEqual(api.calls.deleteInstance, ['i1']);
    assert.equal(doc.querySelector('#day-list .task'), null);
  });

  it('stops the whole series from a future task', async () => {
    const api = createFakeApi({
      day: makeDay({
        date: '2026-11-23',
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'зарядка',
            progress: 0,
            targetCount: 1,
            status: 'open',
            recurrenceType: 'daily',
          },
        ],
      }),
    });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-23' });

    doc.querySelector('[data-action=delete-request]').click();
    doc.querySelector('[data-action=stop-series-from]').click();
    await settle();

    assert.deepEqual(api.calls.stopSeriesFrom, [['s1', '2026-11-23']]);
  });

  it('asks once for a one-off future goal and can cancel', async () => {
    const api = createFakeApi({
      day: makeDay({
        date: '2026-11-23',
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'разово',
            progress: 0,
            targetCount: 1,
            status: 'open',
            recurrenceType: 'once',
          },
        ],
      }),
    });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-23' });

    doc.querySelector('[data-action=delete-request]').click();
    assert.equal(doc.querySelector('[data-action=stop-series-from]'), null);
    assert.match(doc.querySelector('[data-action=delete-instance]').textContent, /Удалить/);

    doc.querySelector('[data-action=cancel-delete]').click();
    assert.deepEqual(api.calls.deleteInstance, []);
    assert.ok(doc.querySelector('[data-action=delete-request]'));
  });

  it('toggles weekly goals', async () => {
    const api = createFakeApi({
      day: makeDay({
        weeklyGoals: [
          { id: 'w1', seriesId: 'sw', week: '2026-W47', title: 'спортзал', status: 'open', completedAt: null },
        ],
      }),
    });
    const { doc } = await mount({ api });

    assert.equal(doc.getElementById('weekly-block').hidden, false);
    doc.querySelector('[data-action=week-toggle]').click();
    await settle();

    assert.deepEqual(api.calls.weekToggle, [['w1', 'closed']]);
  });

  it('navigates weeks through the strip', async () => {
    const api = createFakeApi();
    const { doc, window } = await mount({ api });

    doc.querySelectorAll('.week-nav')[1].click();
    await settle();

    assert.equal(window.location.pathname, '/day/2026-11-23');
  });

  it('shows mutation errors', async () => {
    const api = createFakeApi({
      failures: { day: new ApiError('network_error', 'Сервер не отвечает.', { status: 0 }) },
    });
    const { doc } = await mount({ api });

    assert.match(doc.getElementById('day-status').textContent, /Сервер не отвечает/);
  });
});

describe('month panel', () => {
  it('is hidden until toggled, then loads the selected month', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    const toggle = doc.getElementById('month-toggle');
    const panel = doc.getElementById('month-panel');

    const week = doc.getElementById('week-strip');
    assert.equal(panel.hidden, true);
    assert.equal(week.hidden, false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.ok(toggle.querySelector('svg'));
    assert.equal(toggle.textContent.trim(), '');

    toggle.click();
    await settle();

    assert.equal(panel.hidden, false);
    assert.equal(week.hidden, true);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-label'), 'Показать неделю');
    assert.equal(api.calls.range, 2);
    assert.match(panel.textContent, /ноябрь 2026/i);
    assert.equal(doc.querySelectorAll('.month-day[data-date]').length, 30);
    assert.equal(doc.querySelector('.month-day[href="/day/2026-11-22"]').getAttribute('aria-current'), 'date');
  });

  it('navigates months and closes with Escape', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    doc.getElementById('month-toggle').click();
    await settle();

    doc.querySelector('[data-month-step="1"]').click();
    await settle();
    assert.match(doc.getElementById('month-panel').textContent, /декабрь 2026/i);

    fire(doc.body, 'keydown', { key: 'Escape' });
    await settle();
    assert.equal(doc.getElementById('month-panel').hidden, true);
    assert.equal(doc.getElementById('week-strip').hidden, false);
    assert.equal(doc.getElementById('month-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(doc.getElementById('month-toggle').getAttribute('aria-label'), 'Показать месяц');
  });

  it('shows a month load error in the panel', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    api.days.getRange = async () => {
      throw new ApiError('internal_error', 'Нет месяца', { status: 500 });
    };

    doc.getElementById('month-toggle').click();
    await settle();

    const panel = doc.getElementById('month-panel');
    assert.equal(panel.hidden, false);
    assert.match(panel.textContent, /Не удалось загрузить месяц/);
    assert.equal(panel.querySelector('[role="alert"]') !== null, true);
  });

  it('closes the month when a day is selected', async () => {
    const api = createFakeApi();
    const { doc, window } = await mount({ api });
    doc.getElementById('month-toggle').click();
    await settle();

    doc.querySelector('.month-day[href="/day/2026-11-23"]').click();
    await settle();

    assert.equal(window.location.pathname, '/day/2026-11-23');
    assert.equal(doc.getElementById('month-panel').hidden, true);
    assert.equal(doc.getElementById('week-strip').hidden, false);
  });

  it('collapses back to the week on the toggle', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    const toggle = doc.getElementById('month-toggle');
    toggle.click();
    await settle();
    assert.equal(doc.getElementById('week-strip').hidden, true);

    toggle.click();
    await settle();
    assert.equal(doc.getElementById('month-panel').hidden, true);
    assert.equal(doc.getElementById('week-strip').hidden, false);
  });
});

describe('profile', () => {
  async function openProfile({ api, prepare } = {}) {
    const mounted = await mount({ api, prepare });
    await mounted.app.navigate('/profile');
    await settle();
    return mounted;
  }

  it('saves the time zone', async () => {
    const api = createFakeApi();
    const { doc, app } = await mount({ api });

    await app.navigate('/profile');
    await settle();

    doc.getElementById('timezone').value = 'Europe/Berlin';
    submit(doc, '#timezone-form');
    await settle();

    assert.deepEqual(api.calls.timezone, ['Europe/Berlin']);
    assert.match(doc.getElementById('timezone-status').textContent, /сохранён/);
  });

  it('keeps the stored time zone selected even when the browser list lacks it', async () => {
    const api = createFakeApi({ user: { ...regularUser, timezone: 'Asia/Ho_Chi_Minh' } });
    const { doc } = await openProfile({ api });

    const select = doc.getElementById('timezone');
    assert.equal(select.value, 'Asia/Ho_Chi_Minh');
    assert.ok([...select.options].some((option) => option.value === 'Asia/Ho_Chi_Minh'));
  });

  it('always offers UTC in the time zone select', async () => {
    const api = createFakeApi({ user: { ...regularUser, timezone: 'UTC' } });
    const { doc } = await openProfile({ api });

    const select = doc.getElementById('timezone');
    assert.equal(select.value, 'UTC');
    assert.ok([...select.options].some((option) => option.value === 'UTC'));
  });

  it('adds a visibility toggle to every password field in settings', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({ api });

    const toggles = doc.getElementById('password-form').querySelectorAll('.password-toggle');
    assert.equal(toggles.length, 2);

    toggles[0].click();
    assert.equal(doc.getElementById('current-password').type, 'text');
    toggles[1].click();
    assert.equal(doc.getElementById('new-password').type, 'text');
  });

  it('reports browsers without push support', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({ api });

    assert.match(doc.getElementById('notifications-status').textContent, /не поддерживает/);
    assert.equal(doc.getElementById('notifications-form').hidden, true);
    assert.equal(api.calls.pushConfig, 0);
  });

  it('asks iPhone users to install the PWA first', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({ api, prepare: (window) => installPush(window, { ios: true }) });

    assert.equal(doc.getElementById('notifications-hint').hidden, false);
    assert.match(doc.getElementById('notifications-hint').textContent, /экрана «Домой»/);
    assert.equal(doc.getElementById('notifications-subscribe').disabled, true);
  });

  it('explains a denied notification permission', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({ api, prepare: (window) => installPush(window, { permission: 'denied' }) });

    assert.equal(doc.getElementById('notifications-hint').hidden, false);
    assert.match(doc.getElementById('notifications-hint').textContent, /отклонено/);
    assert.equal(doc.getElementById('notifications-subscribe').disabled, true);
  });

  it('says when the server has no push keys', async () => {
    const api = createFakeApi({ push: { enabled: false } });
    const { doc } = await openProfile({ api, prepare: (window) => installPush(window) });

    assert.match(doc.getElementById('notifications-status').textContent, /не настроены на сервере/);
    assert.equal(doc.getElementById('notifications-form').hidden, true);
  });

  it('connects this device and enables the summary', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({ api, prepare: (window) => installPush(window) });

    doc.getElementById('notifications-subscribe').click();
    await settle();

    assert.equal(api.calls.pushSubscribe.length, 1);
    assert.match(api.calls.pushSubscribe[0].endpoint, /push\.example\.com/);
    assert.equal(api.calls.pushSubscribe[0].keys.p256dh.length, 87);
    assert.deepEqual(api.calls.notifications, [{ enabled: true, summaryTime: '09:00' }]);
    assert.match(doc.getElementById('notifications-status').textContent, /Сводка включена.*Это устройство подключено/);
    assert.equal(doc.getElementById('notifications-subscribe').hidden, true);
    assert.equal(doc.getElementById('notifications-unsubscribe').hidden, false);
    assert.match(doc.getElementById('notifications-device-status').textContent, /подключено/);
  });

  it('does not subscribe when the permission prompt is declined', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({
      api,
      prepare: (window) => installPush(window, { permission: 'default', requestPermission: () => 'denied' }),
    });

    doc.getElementById('notifications-subscribe').click();
    await settle();

    assert.equal(api.calls.pushSubscribe.length, 0);
    assert.equal(doc.getElementById('notifications-hint').hidden, false);
    assert.match(doc.getElementById('notifications-hint').textContent, /отклонено/);
    assert.equal(doc.getElementById('notifications-subscribe').disabled, true);
  });

  it('saves the summary time and the enabled flag', async () => {
    const api = createFakeApi();
    const { doc } = await openProfile({ api, prepare: (window) => installPush(window) });

    doc.getElementById('notifications-time').value = '07:30';
    doc.getElementById('notifications-enabled').checked = true;
    submit(doc, '#notifications-form');
    await settle();

    assert.deepEqual(api.calls.notifications, [{ enabled: true, summaryTime: '07:30' }]);
    assert.match(doc.getElementById('notifications-status').textContent, /сохранены/);
    assert.doesNotMatch(doc.getElementById('notifications-device-status').textContent, /Сохраняем/);
  });

  it('disconnects the current device', async () => {
    const endpoint = 'https://push.example.com/device';
    const api = createFakeApi({
      push: { devices: [{ id: 'd1', endpoint, userAgent: 'test', createdAt: ISO, lastSeenAt: ISO }] },
    });
    const { doc } = await openProfile({
      api,
      prepare: (window) => installPush(window, { subscription: makePushSubscription(endpoint) }),
    });

    assert.equal(doc.getElementById('notifications-unsubscribe').hidden, false);
    doc.getElementById('notifications-unsubscribe').click();
    await settle();

    assert.deepEqual(api.calls.pushUnsubscribe, ['d1']);
    assert.match(doc.getElementById('notifications-device-status').textContent, /отключено/);
  });

  it('shows an error when notification settings do not save', async () => {
    const api = createFakeApi({
      failures: { notifications: new ApiError('internal_error', 'Не сохранилось', { status: 500 }) },
    });
    const { doc } = await openProfile({ api, prepare: (window) => installPush(window) });

    submit(doc, '#notifications-form');
    await settle();

    assert.match(doc.getElementById('notifications-status').textContent, /Не сохранилось/);
    assert.doesNotMatch(doc.getElementById('notifications-device-status').textContent, /Сохраняем/);
  });

  it('logs out to the login screen', async () => {
    const api = createFakeApi();
    const { doc, window } = await mount({ api });

    doc.getElementById('logout').click();
    await settle();

    assert.equal(api.calls.logout, 1);
    assert.equal(window.location.pathname, '/login');
    assert.equal(doc.getElementById('user-nav').hidden, true);
  });
});

describe('self profile', () => {
  it('links the nav to the own profile and settings', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const profile = doc.getElementById('nav-profile');
    const settings = doc.getElementById('nav-settings');

    assert.equal(profile.getAttribute('href'), `/users/${regularUser.id}`);
    assert.equal(profile.textContent.trim(), 'Профиль');
    assert.equal(settings.getAttribute('href'), '/profile');
    assert.equal(settings.textContent.trim(), 'Настройки');
    assert.equal(doc.getElementById('nav-admin').hidden, true);
  });

  it('renders own profile and statistics', async () => {
    const api = createFakeApi();
    const { doc, window, app } = await mount({ api });

    await app.navigate(`/users/${regularUser.id}`);
    await settle();

    assert.equal(window.location.pathname, `/users/${regularUser.id}`);
    assert.equal(doc.getElementById('self-view').hidden, false);
    assert.match(doc.getElementById('self-content').textContent, /alice/);
    assert.match(doc.getElementById('self-content').textContent, /Всего задач/);
    assert.match(doc.getElementById('self-content').textContent, /Неделя/);
    assert.equal(doc.querySelector('#self-content .admin-calendar'), null);
    assert.equal(doc.querySelector('#self-content [data-action]'), null);
    assert.equal(doc.querySelector('#self-content .actions-row'), null);
    assert.ok(doc.querySelector('#self-content .heatmap'));
    assert.ok(doc.querySelector('#self-content .daily-chart'));
    assert.match(doc.getElementById('self-content').textContent, /Недельные цели/);
    assert.match(doc.getElementById('self-content').textContent, /По заданиям/);
    assert.equal(doc.querySelectorAll('#self-content .series-row').length, 2);
    assert.match(doc.getElementById('self-content').textContent, /Почистить зубы/);
    assert.match(doc.getElementById('self-content').textContent, /серия 5/);
    assert.match(doc.getElementById('self-content').textContent, /Вехи/);
    assert.equal(doc.querySelectorAll('#self-content .milestone.is-earned').length, 2);
    assert.match(doc.getElementById('self-content').textContent, /7 дней подряд/);
    assert.equal(api.calls.meDashboard, 1);
  });

  it('hides the per-series section when there is no data', async () => {
    const api = createFakeApi({ selfSeries: [] });
    const { doc, app } = await mount({ api });

    await app.navigate(`/users/${regularUser.id}`);
    await settle();

    assert.equal(doc.querySelector('#self-content .series-row'), null);
  });

  it('redirects a foreign id to the own profile', async () => {
    const api = createFakeApi();
    const { doc, window, app } = await mount({ api });

    await app.navigate(`/users/${adminUser.id}`);
    await settle();

    assert.equal(window.location.pathname, `/users/${regularUser.id}`);
    assert.match(doc.getElementById('self-content').textContent, /alice/);
    assert.doesNotMatch(doc.getElementById('self-content').textContent, /boss/);
    assert.equal(api.calls.meDashboard, 1);
  });

  it('redirects an anonymous visitor to login', async () => {
    const api = createFakeApi({ user: null });
    const { window, app } = await mount({ api });

    await app.navigate(`/users/${regularUser.id}`);
    await settle();

    assert.equal(window.location.pathname, '/login');
  });

  it('lets an admin see the admin link and own profile', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: [adminUser] });
    const { doc, app } = await mount({ api });

    assert.equal(doc.getElementById('nav-admin').hidden, false);
    assert.equal(doc.getElementById('nav-profile').getAttribute('href'), `/users/${adminUser.id}`);

    await app.navigate(`/users/${adminUser.id}`);
    await settle();

    assert.match(doc.getElementById('self-content').textContent, /boss/);
    assert.equal(doc.querySelector('#self-content [data-action]'), null);
  });

  it('calls the settings screen «Настройки»', async () => {
    const api = createFakeApi();
    const { doc, app } = await mount({ api });

    await app.navigate('/profile');
    await settle();

    assert.equal(doc.getElementById('profile-heading').textContent, 'Настройки');
    assert.ok(doc.getElementById('password-form'));
    assert.ok(doc.getElementById('timezone-form'));
  });

  it('shows a profile API error', async () => {
    const api = createFakeApi({
      failures: { meDashboard: new ApiError('internal_error', 'Нет статистики', { status: 500 }) },
    });
    const { doc, app } = await mount({ api });

    await app.navigate(`/users/${regularUser.id}`);
    await settle();

    assert.match(doc.getElementById('self-status').textContent, /Нет статистики/);
    assert.equal(doc.getElementById('self-view').hidden, false);
  });
});

describe('admin screens', () => {
  const users = [
    {
      ...adminUser,
      lastActivityAt: ISO,
      stats: {
        totalTasks: 1,
        plannedToday: 1,
        closedToday: 1,
        streakDays: 2,
        closedDays: 12,
        closedPct: 80,
        avgPerDay: 0.7,
        weeklyPlanned: 3,
        weeklyClosed: 2,
        weeklyClosedPct: 75,
        weeklyStreak: 4,
      },
    },
    {
      ...regularUser,
      lastActivityAt: ISO,
      stats: {
        totalTasks: 4,
        plannedToday: 5,
        closedToday: 2,
        streakDays: 3,
        closedDays: 9,
        closedPct: 60,
        avgPerDay: 1.2,
        weeklyPlanned: 2,
        weeklyClosed: 1,
        weeklyClosedPct: 50,
        weeklyStreak: 1,
      },
    },
  ];

  it('blocks regular users from the admin area', async () => {
    const api = createFakeApi();
    const { window, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    assert.equal(window.location.pathname, '/');
    assert.equal(api.calls.adminList, 0);
  });

  it('lists users for an admin', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: users });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    assert.equal(doc.querySelectorAll('#admin-content tbody tr').length, 2);
    assert.match(doc.querySelectorAll('#admin-content tbody tr')[1].textContent, /alice/);
    assert.match(doc.querySelectorAll('#admin-content tbody tr')[1].textContent, /1\/2/);
    assert.equal(doc.getElementById('nav-admin').hidden, false);
  });

  it('renders the same users as a table and as cards', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: users });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    const tableRows = [...doc.querySelectorAll('#admin-content table.users tbody tr')];
    const cards = [...doc.querySelectorAll('#admin-content .users-cards .user-card')];
    assert.equal(cards.length, tableRows.length);
    assert.match(cards[1].textContent, /alice/);
    assert.match(cards[1].textContent, /1\/2/);
    assert.equal(doc.querySelectorAll('#new-password').length, 1);
    assert.ok(doc.getElementById('create-user-password'));
    assert.equal(doc.querySelector('label[for="create-user-username"]').textContent, 'Новый пользователь');
  });

  it('renders an empty users state without cards', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: [] });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    assert.match(doc.querySelector('.empty').textContent, /Пользователей пока нет/);
    assert.equal(doc.querySelector('.users-cards'), null);
  });

  it('uses an em dash when a user has no weekly goals', async () => {
    const stats = { ...users[1].stats, weeklyPlanned: 0, weeklyClosed: 0 };
    const api = createFakeApi({
      user: adminUser,
      adminUsers: [{ ...users[1], stats }],
    });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    const card = doc.querySelector('.users-cards .user-card');
    assert.match(card.textContent, /—/);
  });

  it('creates a user from the visible admin form', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: users });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    const form = doc.getElementById('create-user');
    form.elements.namedItem('username').value = 'carol';
    form.elements.namedItem('password').value = 'correct horse';
    submit(doc, '#create-user');
    await settle();

    assert.deepEqual(api.calls.adminCreate, [['carol', 'correct horse']]);
  });

  const calendarDay = {
    date: '2026-11-22',
    today: '2026-11-22',
    editable: false,
    readOnly: true,
    tasks: [{ id: 'i1', seriesId: 's1', title: 'почистить зубы', progress: 1, targetCount: 2, status: 'open' }],
    weeklyGoals: [{ id: 'w1', seriesId: 'sw', week: '2026-W47', title: 'спортзал', status: 'open', completedAt: null }],
    summary: { total: 1, closed: 0, skipped: 0, open: 1 },
    isClosed: false,
  };

  it('renders the read-only calendar in a user card', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: users, adminDay: calendarDay });
    const { doc, app } = await mount({ api });

    await app.navigate(`/admin/users/${regularUser.id}?date=2026-11-22`);
    await settle();

    assert.match(doc.querySelector('.detail-title').textContent, /alice/);
    assert.match(doc.querySelector('.admin-calendar .day-title').textContent, /22 ноября/);
    assert.match(doc.querySelector('.admin-calendar .task-progress-label').textContent, /1 из 2/);
    assert.match(doc.querySelector('.day-zone').textContent, /UTC · только просмотр/);
    assert.match(doc.querySelector('.admin-calendar').textContent, /спортзал/);
    assert.equal(doc.querySelector('.admin-calendar [data-action]'), null);
    assert.match(doc.querySelector('#admin-content .stats').textContent, /Неделя/);
    assert.match(doc.querySelector('#admin-content .stats').textContent, /50%/);
  });

  it('navigates weeks and keeps the date in the URL', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: users, adminDay: calendarDay });
    const { doc, window } = await mount({
      api,
      url: `http://localhost/admin/users/${regularUser.id}`,
      now: () => new Date('2026-11-22T12:00:00.000Z'),
    });
    await settle();

    doc.querySelectorAll('.admin-calendar .week-nav')[1].click();
    await settle();

    assert.equal(window.location.search, '?date=2026-11-23');
    assert.equal(api.calls.adminDay.at(-1)[1], '2026-11-23');
  });

  it('defaults to the user today in their time zone', async () => {
    const api = createFakeApi({
      user: adminUser,
      adminUsers: [{ ...users[1], timezone: 'Asia/Saigon' }],
      adminDay: calendarDay,
    });
    await mount({
      api,
      url: `http://localhost/admin/users/${regularUser.id}`,
      now: () => new Date('2026-11-22T17:30:00.000Z'),
    });
    await settle();

    assert.equal(api.calls.adminDay.at(-1)[1], '2026-11-23');
  });

  it('falls back from an invalid date query', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: users, adminDay: calendarDay });
    const { window } = await mount({
      api,
      url: `http://localhost/admin/users/${regularUser.id}?date=not-a-date`,
      now: () => new Date('2026-11-22T12:00:00.000Z'),
    });
    await settle();

    assert.equal(window.location.search, '?date=2026-11-22');
    assert.equal(api.calls.adminDay.at(-1)[1], '2026-11-22');
  });

  it('shows an empty calendar day and API errors', async () => {
    const empty = createFakeApi({
      user: adminUser,
      adminUsers: users,
      adminDay: { ...calendarDay, tasks: [], weeklyGoals: [], summary: { total: 0, closed: 0, skipped: 0, open: 0 } },
    });
    const emptyMount = await mount({
      api: empty,
      url: `http://localhost/admin/users/${regularUser.id}?date=2026-11-22`,
    });
    await settle();
    assert.match(emptyMount.doc.querySelector('.admin-calendar .empty').textContent, /ничего не запланировано/);

    const failing = createFakeApi({
      user: adminUser,
      adminUsers: users,
      failures: { adminDay: new ApiError('internal_error', 'Ошибка календаря', { status: 500 }) },
    });
    const failingMount = await mount({
      api: failing,
      url: `http://localhost/admin/users/${regularUser.id}?date=2026-11-22`,
    });
    await settle();
    assert.match(failingMount.doc.getElementById('admin-status').textContent, /Ошибка календаря/);
    assert.ok(failingMount.doc.querySelector('.detail-title'));
  });
});

describe('stage A regressions', () => {
  const stats = {
    totalTasks: 1,
    plannedToday: 1,
    closedToday: 0,
    streakDays: 0,
    closedDays: 1,
    closedPct: 50,
    avgPerDay: 0.5,
    weeklyPlanned: 2,
    weeklyClosed: 1,
    weeklyClosedPct: 50,
    weeklyStreak: 0,
  };
  const adminList = [
    { ...adminUser, lastActivityAt: ISO, stats },
    { ...regularUser, lastActivityAt: ISO, stats },
  ];

  it('changes the password from the profile', async () => {
    const api = createFakeApi();
    const { doc, app } = await mount({ api });

    await app.navigate('/profile');
    await settle();

    doc.getElementById('current-password').value = 'correct horse';
    doc.getElementById('new-password').value = 'brand new password';
    submit(doc, '#password-form');
    await settle();

    assert.deepEqual(api.calls.password, [['correct horse', 'brand new password']]);
    assert.match(doc.getElementById('profile-status').textContent, /обновлён/);
  });

  it('shows an invalid current password error', async () => {
    const api = createFakeApi({
      failures: { password: new ApiError('invalid_password', 'Текущий пароль неверен', { status: 401 }) },
    });
    const { doc, app } = await mount({ api });

    await app.navigate('/profile');
    await settle();
    doc.getElementById('current-password').value = 'wrong';
    doc.getElementById('new-password').value = 'brand new password';
    submit(doc, '#password-form');
    await settle();

    assert.match(doc.getElementById('profile-status').textContent, /неверен/);
  });

  it('creates a user from the admin form', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: adminList });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    const form = doc.getElementById('create-user');
    form.elements.namedItem('username').value = 'carol';
    form.elements.namedItem('password').value = 'correct horse';
    submit(doc, '#create-user');
    await settle();

    assert.deepEqual(api.calls.adminCreate, [['carol', 'correct horse']]);
    assert.match(doc.getElementById('admin-status').textContent, /создан/);
  });

  it('adds a visibility toggle to the create-user password field', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: adminList });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    const input = doc.getElementById('create-user-password');
    const toggle = input.closest('.password-field')?.querySelector('.password-toggle');
    assert.ok(toggle, 'create-user form must have a password toggle');

    toggle.click();
    assert.equal(input.type, 'text');
  });

  it('disables and enables a user from the card', async () => {
    const api = createFakeApi({ user: adminUser, adminUsers: adminList });
    const { doc, app } = await mount({ api });

    await app.navigate(`/admin/users/${regularUser.id}`);
    await settle();

    doc.querySelector('[data-action=disable]').click();
    await settle();

    assert.deepEqual(api.calls.adminStatus, [[regularUser.id, 'disabled']]);
    const enable = doc.querySelector('[data-action=enable]');
    assert.ok(enable);

    enable.click();
    await settle();
    assert.deepEqual(api.calls.adminStatus[1], [regularUser.id, 'active']);
  });

  it('reveals repetition fields conditionally', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const repeat = doc.getElementById('add-repeat');
    const weekday = doc.querySelector('[data-field=weekly]');
    const interval = doc.querySelector('[data-field=every_n_days]');
    const end = doc.querySelector('[data-field=end]');

    repeat.value = 'weekly';
    fire(repeat, 'change');
    assert.equal(weekday.hidden, false);
    assert.equal(interval.hidden, true);

    repeat.value = 'every_n_days';
    fire(repeat, 'change');
    assert.equal(interval.hidden, false);
    assert.equal(weekday.hidden, true);

    repeat.value = 'once';
    fire(repeat, 'change');
    assert.equal(end.hidden, true);
  });

  it('redirects to login when a day request loses the session', async () => {
    const api = createFakeApi({ failures: { day: new ApiError('unauthorized', 'Требуется вход', { status: 401 }) } });
    const { window } = await mount({ api });

    assert.equal(window.location.pathname, '/login');
  });
});

describe('screen guards and error states', () => {
  it('redirects an authenticated user away from login and register', async () => {
    const api = createFakeApi();
    const { window, app } = await mount({ api });

    await app.navigate('/login');
    await settle();
    assert.equal(window.location.pathname, '/');

    await app.navigate('/register');
    await settle();
    assert.equal(window.location.pathname, '/');
  });

  it('redirects invalid dates and unknown routes to the day view', async () => {
    const api = createFakeApi();
    const { window, app } = await mount({ api });

    await app.navigate('/day/2026-02-30');
    await settle();
    assert.equal(window.location.pathname, '/');

    await app.navigate('/nope');
    await settle();
    assert.equal(window.location.pathname, '/');
  });

  it('shows an admin list error', async () => {
    const api = createFakeApi({
      user: adminUser,
      failures: { adminList: new ApiError('internal_error', 'Нет списка', { status: 500 }) },
    });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();

    assert.match(doc.getElementById('admin-status').textContent, /Нет списка/);
  });

  it('shows admin create and status errors', async () => {
    const api = createFakeApi({
      user: adminUser,
      adminUsers: [{ ...regularUser, stats: {} }],
      failures: {
        adminCreate: new ApiError('username_taken', 'Имя занято', { status: 409 }),
        adminStatus: new ApiError('internal_error', 'Не отключился', { status: 500 }),
      },
    });
    const { doc, app } = await mount({ api });

    await app.navigate('/admin');
    await settle();
    const form = doc.getElementById('create-user');
    form.elements.namedItem('username').value = 'carol';
    form.elements.namedItem('password').value = 'correct horse';
    submit(doc, '#create-user');
    await settle();
    assert.match(doc.getElementById('admin-status').textContent, /Имя занято/);

    await app.navigate(`/admin/users/${regularUser.id}`);
    await settle();
    doc.querySelector('[data-action=disable]').click();
    await settle();
    assert.match(doc.getElementById('admin-status').textContent, /Не отключился/);
  });

  it('shows a time zone error and logs out when the password session expires', async () => {
    const timezoneApi = createFakeApi({
      failures: { timezone: new ApiError('internal_error', 'Пояс не сохранён', { status: 500 }) },
    });
    const first = await mount({ api: timezoneApi });
    await first.app.navigate('/profile');
    await settle();
    first.doc.getElementById('timezone').value = 'Europe/Berlin';
    submit(first.doc, '#timezone-form');
    await settle();
    assert.match(first.doc.getElementById('timezone-status').textContent, /Пояс не сохранён/);

    const passwordApi = createFakeApi({
      failures: { password: new ApiError('unauthorized', 'Требуется вход', { status: 401 }) },
    });
    const second = await mount({ api: passwordApi });
    await second.app.navigate('/profile');
    await settle();
    second.doc.getElementById('current-password').value = 'correct horse';
    second.doc.getElementById('new-password').value = 'brand new password';
    submit(second.doc, '#password-form');
    await settle();
    assert.equal(second.window.location.pathname, '/login');
  });

  it('logs out locally even when the API fails', async () => {
    const api = createFakeApi({ failures: { logout: new ApiError('network_error', 'Сеть', { status: 0 }) } });
    const { doc, window } = await mount({ api });

    doc.getElementById('logout').click();
    await settle();

    assert.equal(api.calls.logout, 1);
    assert.equal(window.location.pathname, '/login');
  });

  it('handles unauthorized day mutations and add-task failures', async () => {
    const mutationApi = createFakeApi({
      failures: { progress: new ApiError('unauthorized', 'Требуется вход', { status: 401 }) },
    });
    const first = await mount({ api: mutationApi });
    first.doc.querySelector('[data-action=progress][data-delta="1"]').click();
    await settle();
    assert.equal(first.window.location.pathname, '/login');

    const addApi = createFakeApi({
      failures: { createTask: new ApiError('internal_error', 'Не добавилось', { status: 500 }) },
    });
    const second = await mount({ api: addApi });
    second.doc.getElementById('add-task-toggle').click();
    second.doc.getElementById('add-title').value = 'зарядка';
    submit(second.doc, '#add-task');
    await settle();
    assert.match(second.doc.getElementById('add-task-error').textContent, /Не добавилось/);
    assert.equal(second.doc.getElementById('add-task-error').hidden, false);
    assert.equal(second.doc.getElementById('day-status').textContent, '');
  });

  it('clears the add error after a successful retry', async () => {
    const failures = { createTask: new ApiError('internal_error', 'Не добавилось', { status: 500 }) };
    const api = createFakeApi({ failures });
    const { doc } = await mount({ api });

    doc.getElementById('add-task-toggle').click();
    doc.getElementById('add-title').value = 'зарядка';
    submit(doc, '#add-task');
    await settle();

    const error = doc.getElementById('add-task-error');
    assert.equal(error.hidden, false);

    delete failures.createTask;
    submit(doc, '#add-task');
    await settle();

    assert.equal(error.hidden, true);
    assert.equal(doc.getElementById('add-task').hidden, true);
    assert.equal(api.calls.create.length, 2);
  });

  it('falls back to UTC when the self profile has no time zone', async () => {
    const api = createFakeApi({ user: { ...regularUser, timezone: undefined } });
    const { doc, app } = await mount({ api });

    await app.navigate(`/users/${regularUser.id}`);
    await settle();

    assert.match(doc.getElementById('self-content').textContent, /UTC/);
  });
});

describe('day screen requests', () => {
  it('starts the day and the week range in parallel', async () => {
    const { doc } = loadPage();
    const calls = [];
    let releaseDay;
    const dayGate = new Promise((resolve) => {
      releaseDay = resolve;
    });

    const client = {
      days: {
        async getDay(date) {
          calls.push('day');
          await dayGate;
          return {
            date,
            today: date,
            editable: true,
            tasks: [],
            weeklyGoals: [],
            summary: { total: 0, closed: 0, skipped: 0, open: 0 },
            isClosed: false,
          };
        },
        async getRange() {
          calls.push('range');
          return [];
        },
      },
    };
    const dispatched = [];
    const screen = createDayScreen({
      doc,
      client,
      store: { getState: () => ({ day: { date: null } }) },
      dispatch: (action) => dispatched.push(action),
      handleUnauthorized: () => {},
    });

    const pending = screen.load('2026-11-22');
    await Promise.resolve();

    assert.deepEqual(calls, ['day', 'range'], 'both requests must start before the first one resolves');

    releaseDay();
    await pending;

    assert.equal(dispatched.at(-1).type, 'day/loaded');
  });
});

describe('day screen mutations without reload', () => {
  it('applies progress without re-reading the day', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    const dayCalls = api.calls.day.length;

    doc.querySelector('[data-action=progress][data-delta="1"]').click();
    await settle();

    assert.deepEqual(api.calls.progress, [['i1', 1]]);
    assert.equal(api.calls.day.length, dayCalls, 'no full day reload');
    assert.equal(doc.getElementById('day-state').textContent, 'день закрыт');
  });

  it('applies skip without re-reading the day', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    const dayCalls = api.calls.day.length;

    doc.querySelector('[data-action=skip]').click();
    await settle();

    assert.deepEqual(api.calls.skip, ['i1']);
    assert.equal(api.calls.day.length, dayCalls);
    assert.ok(doc.querySelector('.task.is-skipped'));
  });

  it('removes a deleted occurrence without re-reading the day', async () => {
    const api = createFakeApi({
      day: makeDay({
        date: '2026-11-23',
        tasks: [
          {
            id: 'i1',
            seriesId: 's1',
            title: 'зарядка',
            progress: 0,
            targetCount: 1,
            status: 'open',
            recurrenceType: 'daily',
          },
        ],
      }),
    });
    const { doc } = await mount({ api, url: 'http://localhost/day/2026-11-23' });
    const dayCalls = api.calls.day.length;

    doc.querySelector('[data-action=delete-request]').click();
    doc.querySelector('[data-action=delete-instance]').click();
    await settle();

    assert.deepEqual(api.calls.deleteInstance, ['i1']);
    assert.equal(api.calls.day.length, dayCalls, 'no full day reload');
    assert.equal(doc.querySelector('#day-list .task'), null);
  });

  it('applies a weekly goal toggle without re-reading the day', async () => {
    const api = createFakeApi({
      day: makeDay({
        weeklyGoals: [
          { id: 'w1', seriesId: 'sw', week: '2026-W47', title: 'спортзал', status: 'open', completedAt: null },
        ],
      }),
    });
    const { doc } = await mount({ api });
    const dayCalls = api.calls.day.length;

    doc.querySelector('[data-action=week-toggle]').click();
    await settle();

    assert.deepEqual(api.calls.weekToggle, [['w1', 'closed']]);
    assert.equal(api.calls.day.length, dayCalls);
    assert.ok(doc.querySelector('#weekly-list .task.is-done'));
  });

  it('refreshes only the week strip after a move', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    const dayCalls = api.calls.day.length;
    const rangeCalls = api.calls.range;

    doc.querySelector('[data-action=move-request]').click();
    const form = doc.querySelector('[data-move-form]');
    form.querySelector('input[type=date]').value = '2026-11-25';
    fire(form, 'submit');
    await settle();

    assert.deepEqual(api.calls.move, [['i1', '2026-11-25']]);
    assert.equal(api.calls.day.length, dayCalls, 'no full day reload');
    assert.equal(api.calls.range, rangeCalls + 1, 'week strip refreshed in the background');
    assert.equal(doc.querySelector('#day-list .task'), null);
  });
});

describe('cached user and loading skeleton', () => {
  const CACHE_KEY = 'tasks:user:v1';

  it('renders from the cached user without waiting for auth/me', async () => {
    const { doc, window } = loadPage('http://localhost/');
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(regularUser));

    const api = createFakeApi();
    const originalMe = api.auth.me.bind(api.auth);
    let releaseAuth;
    const authGate = new Promise((resolve) => {
      releaseAuth = resolve;
    });
    api.auth.me = async () => {
      await authGate;
      return originalMe();
    };

    mountApp({ document: doc, window, api });
    await flushUntil(() => doc.getElementById('day-view').hidden === false);

    assert.equal(doc.getElementById('user-nav').hidden, false);
    assert.equal(doc.getElementById('auth-view').hidden, true);

    releaseAuth();
    await flush();
    assert.equal(window.localStorage.getItem(CACHE_KEY) !== null, true);
  });

  it('clears the cache and redirects when the session is gone', async () => {
    const { doc, window } = loadPage('http://localhost/');
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(regularUser));

    const api = createFakeApi({ user: null });
    mountApp({ document: doc, window, api });

    await flushUntil(() => window.location.pathname === '/login');
    assert.equal(window.localStorage.getItem(CACHE_KEY), null);
    assert.equal(doc.getElementById('auth-view').hidden, false);
  });

  it('clears the cache on logout', async () => {
    const api = createFakeApi();
    const { doc, window } = await mount({ api });
    assert.notEqual(window.localStorage.getItem(CACHE_KEY), null);

    doc.getElementById('logout').click();
    await settle();

    assert.equal(window.localStorage.getItem(CACHE_KEY), null);
  });

  it('ignores a corrupted cache', async () => {
    const { doc, window } = loadPage('http://localhost/');
    window.localStorage.setItem(CACHE_KEY, '{broken');

    const api = createFakeApi();
    mountApp({ document: doc, window, api });
    await flushUntil(() => doc.getElementById('day-view').hidden === false);

    assert.equal(doc.querySelector('#day-list .task') !== null, true);
  });

  it('shows a skeleton while the first day load is pending', async () => {
    const { doc, window } = loadPage('http://localhost/');
    const api = createFakeApi();
    const originalGetDay = api.days.getDay.bind(api.days);
    let releaseDay;
    const dayGate = new Promise((resolve) => {
      releaseDay = resolve;
    });
    api.days.getDay = async (date) => {
      await dayGate;
      return originalGetDay(date);
    };

    mountApp({ document: doc, window, api });
    await flushUntil(() => doc.querySelectorAll('#day-list .skeleton').length === 3);

    assert.equal(doc.getElementById('day-list').getAttribute('aria-busy'), 'true');
    assert.equal(doc.getElementById('week-strip').getAttribute('aria-busy'), 'true');

    releaseDay();
    await flushUntil(() => doc.querySelectorAll('#day-list .skeleton').length === 0);
    assert.equal(doc.getElementById('day-list').getAttribute('aria-busy'), null);
    assert.ok(doc.querySelector('#day-list .task'));
  });
});

describe('task progress bar (variant B)', () => {
  const closedTask = (overrides = {}) => ({
    id: 'i1',
    seriesId: 's1',
    title: 'зарядка',
    progress: 1,
    targetCount: 1,
    status: 'closed',
    completedAt: '2026-11-22T06:00:00.000Z',
    ...overrides,
  });

  const dayWith = (tasks, overrides = {}) =>
    makeDay({
      tasks,
      summary: (() => {
        const closed = tasks.filter((task) => task.status === 'closed').length;
        const skipped = tasks.filter((task) => task.status === 'skipped').length;
        return { total: tasks.length, closed, skipped, open: tasks.length - closed - skipped };
      })(),
      ...overrides,
    });

  it('shows an empty progress bar for an open single task', async () => {
    const api = createFakeApi({
      day: dayWith([{ id: 'i1', seriesId: 's1', title: 'вода', progress: 0, targetCount: 1, status: 'open' }]),
    });
    const { doc } = await mount({ api });

    const bar = doc.querySelector('.task .task-progress');
    assert.equal(bar.getAttribute('role'), 'progressbar');
    assert.equal(bar.getAttribute('aria-valuemin'), '0');
    assert.equal(bar.getAttribute('aria-valuemax'), '1');
    assert.equal(bar.getAttribute('aria-valuenow'), '0');
    assert.equal(bar.querySelector('.task-progress-fill').style.width, '0%');
    assert.equal(doc.querySelector('.task-progress-label'), null);
  });

  it('fills the bar and the check for a completed single task', async () => {
    const api = createFakeApi({ day: dayWith([closedTask()]) });
    const { doc } = await mount({ api });

    const row = doc.querySelector('.task');
    assert.ok(row.classList.contains('is-done'));
    assert.ok(row.querySelector('.check.check-button.done'));
    const bar = row.querySelector('.task-progress');
    assert.equal(bar.getAttribute('aria-valuenow'), '1');
    assert.equal(bar.getAttribute('aria-valuemax'), '1');
    assert.equal(bar.querySelector('.task-progress-fill').style.width, '100%');
  });

  it('shows the counter progress as a half-filled bar and a label', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });

    const row = doc.querySelector('.task[data-task-id="i1"]');
    const bar = row.querySelector('.task-progress');
    assert.equal(bar.getAttribute('aria-valuemax'), '2');
    assert.equal(bar.getAttribute('aria-valuenow'), '1');
    assert.equal(bar.querySelector('.task-progress-fill').style.width, '50%');
    assert.equal(row.querySelector('.task-progress-label').textContent, '1 из 2');
    assert.equal(row.querySelectorAll('.counter-btn').length, 2);
    assert.equal(row.querySelector('.counter-value'), null);
  });

  it('marks a completed counter with a full bar, a seal check and a done label', async () => {
    const api = createFakeApi({
      day: dayWith([closedTask({ progress: 2, targetCount: 2 })]),
    });
    const { doc } = await mount({ api });

    const row = doc.querySelector('.task');
    assert.ok(row.classList.contains('is-done'));
    assert.ok(row.querySelector('.check.static.done'));
    assert.equal(row.querySelector('.task-progress-label').textContent, '2 из 2 · выполнено');
    assert.equal(row.querySelector('.task-progress-fill').style.width, '100%');
    assert.equal(row.querySelector('.counter-btn[data-delta="1"]').disabled, true);
    assert.equal(row.querySelector('.counter-btn[data-delta="-1"]').disabled, false);
  });

  it('updates the bar and label without re-reading the day after a tap', async () => {
    const api = createFakeApi();
    const { doc } = await mount({ api });
    const dayCalls = api.calls.day.length;

    doc.querySelector('[data-action=progress][data-delta="1"]').click();
    await settle();

    const row = doc.querySelector('.task[data-task-id="i1"]');
    assert.equal(api.calls.day.length, dayCalls);
    assert.equal(row.querySelector('.task-progress-fill').style.width, '100%');
    assert.equal(row.querySelector('.task-progress-label').textContent, '2 из 2 · выполнено');
    assert.ok(row.querySelector('.check.static.done') || row.querySelector('.check.check-button.done'));
  });

  it('keeps a skipped task without a progress bar or counter controls', async () => {
    const api = createFakeApi({
      day: dayWith([{ id: 'i1', seriesId: 's1', title: 'почта', progress: 0, targetCount: 1, status: 'skipped' }]),
    });
    const { doc } = await mount({ api });

    const row = doc.querySelector('.task');
    assert.ok(row.classList.contains('is-skipped'));
    assert.equal(row.querySelector('.task-progress'), null);
    assert.equal(row.querySelector('.counter-btn'), null);
    assert.match(row.textContent, /пропущено/);
  });

  it('shows the bar and the label in a read-only day without counter controls', async () => {
    const api = createFakeApi({
      day: dayWith([{ id: 'i1', seriesId: 's1', title: 'зарядка', progress: 1, targetCount: 2, status: 'open' }], {
        editable: false,
      }),
    });
    const { doc } = await mount({ api });

    const row = doc.querySelector('.task');
    assert.equal(row.querySelector('.task-progress-label').textContent, '1 из 2');
    assert.equal(row.querySelector('.task-progress-fill').style.width, '50%');
    assert.equal(row.querySelector('.counter-btn'), null);
    assert.ok(row.querySelector('.check.static'));
  });
});
