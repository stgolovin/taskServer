import {
  dayStateText,
  renderDayHeader,
  renderTaskGroups,
  renderTaskRow,
  renderWeekStrip,
  renderWeeklyGoalRow,
} from './day-render.js';
import { el } from './dom.js';
import { formatDate, renderStatsGrid, roleLabel, statusLabel } from './stats-view.js';

function createUserForm(doc) {
  return el(
    doc,
    'form',
    { id: 'create-user', class: 'stack create-user', autocomplete: 'off' },
    el(doc, 'label', { for: 'create-user-username', class: 'field-label', text: 'Новый пользователь' }),
    el(doc, 'input', {
      id: 'create-user-username',
      name: 'username',
      type: 'text',
      autocapitalize: 'none',
      spellcheck: 'false',
      maxlength: '32',
      placeholder: 'имя',
      required: true,
    }),
    el(doc, 'label', { for: 'create-user-password', class: 'field-label', text: 'Пароль' }),
    el(doc, 'input', {
      id: 'create-user-password',
      name: 'password',
      type: 'password',
      autocomplete: 'new-password',
      minlength: '10',
      placeholder: 'пароль',
      required: true,
    }),
    el(doc, 'button', { type: 'submit', class: 'btn', text: 'Создать' }),
  );
}

const USER_METRICS = [
  { label: 'Всего', value: (user) => String(user.stats.totalTasks) },
  { label: 'Сегодня', value: (user) => `${user.stats.closedToday}/${user.stats.plannedToday}` },
  { label: 'Серия', value: (user) => String(user.stats.streakDays) },
  {
    label: 'Неделя',
    value: (user) => (user.stats.weeklyPlanned > 0 ? `${user.stats.weeklyClosed}/${user.stats.weeklyPlanned}` : '—'),
  },
  { label: 'Закрыто', value: (user) => `${user.stats.closedPct}%` },
  { label: 'Среднее', value: (user) => String(user.stats.avgPerDay) },
  { label: 'Вход', value: (user) => formatDate(user.lastLoginAt) },
];

function toUserRow(user) {
  return {
    id: user.id,
    username: user.username,
    role: roleLabel(user.role),
    status: statusLabel(user.status),
    statusKind: user.status,
    metrics: USER_METRICS.map((metric) => ({ label: metric.label, value: metric.value(user) })),
  };
}

export function renderAdminList(doc, { users, total }) {
  const header = ['Пользователь', 'Роль', 'Статус', ...USER_METRICS.map((metric) => metric.label)];
  const rows = users.map((user) => toUserRow(user));

  const table =
    users.length === 0
      ? el(doc, 'p', { class: 'empty', text: 'Пользователей пока нет.' })
      : el(
          doc,
          'table',
          { class: 'users' },
          el(doc, 'caption', { class: 'sr-only', text: 'Пользователи и их статистика' }),
          el(
            doc,
            'thead',
            {},
            el(doc, 'tr', {}, ...header.map((label) => el(doc, 'th', { scope: 'col', text: label }))),
          ),
          el(
            doc,
            'tbody',
            {},
            ...rows.map((row) =>
              el(
                doc,
                'tr',
                {},
                el(
                  doc,
                  'td',
                  {},
                  el(doc, 'a', { href: `/admin/users/${row.id}`, 'data-nav': true, text: row.username }),
                ),
                el(doc, 'td', { text: row.role }),
                el(doc, 'td', { class: row.statusKind === 'active' ? 'muted' : 'danger', text: row.status }),
                ...row.metrics.map((metric, index) =>
                  el(
                    doc,
                    'td',
                    index === row.metrics.length - 1 ? { class: 'muted', text: metric.value } : { text: metric.value },
                  ),
                ),
              ),
            ),
          ),
        );

  const cards =
    users.length === 0
      ? null
      : el(
          doc,
          'ul',
          { class: 'users-cards', 'aria-label': 'Пользователи' },
          ...rows.map((row) =>
            el(
              doc,
              'li',
              { class: 'user-card' },
              el(
                doc,
                'div',
                { class: 'user-card-head' },
                el(doc, 'a', {
                  href: `/admin/users/${row.id}`,
                  class: 'user-card-name',
                  'data-nav': true,
                  text: row.username,
                }),
                el(doc, 'span', { class: 'user-card-role', text: row.role }),
                el(doc, 'span', {
                  class: row.statusKind === 'active' ? 'user-card-status muted' : 'user-card-status danger',
                  text: row.status,
                }),
              ),
              el(
                doc,
                'dl',
                { class: 'user-card-metrics' },
                ...row.metrics.map((metric) =>
                  el(
                    doc,
                    'div',
                    { class: 'user-card-metric' },
                    el(doc, 'dt', { text: metric.label }),
                    el(doc, 'dd', { text: metric.value }),
                  ),
                ),
              ),
            ),
          ),
        );

  return el(
    doc,
    'div',
    { class: 'admin-list' },
    createUserForm(doc),
    el(doc, 'p', { class: 'meta', text: `Всего пользователей: ${total}` }),
    table,
    cards,
  );
}

function renderCalendar(doc, user, calendar) {
  const hrefFor = (date) => `/admin/users/${user.id}?date=${date}`;

  const renderRow = (task) => renderTaskRow(doc, task, { editable: false });
  const groups = renderTaskGroups(doc, calendar.tasks, renderRow, { listClass: 'tasks readonly' });
  const taskList =
    calendar.tasks.length === 0
      ? el(doc, 'p', { class: 'empty', text: 'На этот день ничего не запланировано.' })
      : el(doc, 'ul', { class: 'tasks readonly' }, ...(groups ?? calendar.tasks.map(renderRow)));

  const goals =
    calendar.weeklyGoals.length === 0
      ? null
      : el(
          doc,
          'div',
          {},
          el(doc, 'h4', { class: 'sub-title', text: 'На неделе' }),
          el(
            doc,
            'ul',
            { class: 'tasks readonly' },
            ...calendar.weeklyGoals.map((goal) => renderWeeklyGoalRow(doc, goal, { editable: false })),
          ),
        );

  return el(
    doc,
    'section',
    { class: 'admin-calendar', 'aria-label': 'Календарь пользователя' },
    el(
      doc,
      'nav',
      { class: 'week-strip', 'aria-label': 'Неделя' },
      renderWeekStrip(doc, {
        weekDays: calendar.weekDays,
        selected: calendar.date,
        today: calendar.today,
        hrefFor,
        todayHref: hrefFor(calendar.today),
      }),
    ),
    renderDayHeader(doc, {
      date: calendar.date,
      stateText: dayStateText({ summary: calendar.summary, isClosed: calendar.isClosed }),
      timeZone: user.timezone ?? 'UTC',
      readOnly: true,
    }),
    taskList,
    goals,
  );
}

export function renderAdminUser(doc, { user, calendar = null, calendarLoading = false }) {
  return el(
    doc,
    'div',
    { class: 'admin-detail' },
    el(doc, 'a', { href: '/admin', 'data-nav': true, class: 'back', text: '← Все пользователи' }),
    el(
      doc,
      'header',
      { class: 'detail-head' },
      el(doc, 'h3', { class: 'detail-title', text: user.username }),
      el(doc, 'p', {
        class: 'meta',
        text: `${roleLabel(user.role)} · ${statusLabel(user.status)} · с ${formatDate(user.createdAt)}`,
      }),
    ),
    renderStatsGrid(doc, user.stats, { lastLoginAt: user.lastLoginAt }),
    el(
      doc,
      'div',
      { class: 'actions-row' },
      el(doc, 'button', {
        type: 'button',
        class: user.status === 'active' ? 'btn' : 'btn btn-ink',
        'data-action': user.status === 'active' ? 'disable' : 'enable',
        'data-user-id': user.id,
        text: user.status === 'active' ? 'Отключить' : 'Включить',
      }),
    ),
    el(doc, 'h4', { class: 'sub-title', text: 'Календарь' }),
    calendar
      ? renderCalendar(doc, user, calendar)
      : el(doc, 'p', { class: 'empty', text: calendarLoading ? 'Загрузка…' : 'Нет данных календаря.' }),
  );
}
