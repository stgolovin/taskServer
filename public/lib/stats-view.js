import { el } from './dom.js';

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short' });

export const formatDate = (iso) => (iso ? dateFormat.format(new Date(iso)) : '—');
export const roleLabel = (role) => (role === 'admin' ? 'админ' : 'пользователь');
export const statusLabel = (status) => (status === 'active' ? 'активен' : 'отключён');

function stat(doc, label, value) {
  return el(doc, 'div', { class: 'stat' }, el(doc, 'dt', { text: label }), el(doc, 'dd', { text: String(value) }));
}

/** Shared metric grid for the admin user card and the personal profile. */
export function renderStatsGrid(doc, stats, { lastLoginAt = null } = {}) {
  return el(
    doc,
    'dl',
    { class: 'stats' },
    stat(doc, 'Всего задач', stats.totalTasks),
    stat(doc, 'Сегодня', `${stats.closedToday}/${stats.plannedToday}`),
    stat(doc, 'Серия дней', stats.streakDays),
    stat(doc, 'Неделя', `${stats.weeklyClosed}/${stats.weeklyPlanned}`),
    stat(doc, 'Закрытых недель (4)', `${stats.weeklyClosedPct}%`),
    stat(doc, 'Серия недель', stats.weeklyStreak),
    stat(doc, 'Закрыто за 30 дней', stats.closedDays),
    stat(doc, 'Доля закрытых', `${stats.closedPct}%`),
    stat(doc, 'В среднем в день', stats.avgPerDay),
    stat(doc, 'Последний вход', formatDate(lastLoginAt)),
  );
}
