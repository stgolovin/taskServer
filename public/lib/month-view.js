import { formatDay, formatMonth, weekdayOf } from './dates.js';
import { el } from './dom.js';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function dayClasses(day, { selected, today }) {
  const classes = ['month-day'];
  if (day.status === 'closed') classes.push('is-closed');
  else if (day.status === 'open') classes.push('is-open');
  else classes.push('is-empty');
  if (day.date === today) classes.push('is-today');
  if (day.date === selected) classes.push('is-selected');
  return classes.join(' ');
}

function ariaFor(day) {
  const status = day.status === 'closed' ? 'закрыт' : day.status === 'open' ? `открыт, ${day.open}` : 'нет заданий';
  return `${formatDay(day.date)}: ${status}`;
}

/** Month grid rendered inside the day screen's hidden panel. */
export function renderMonthPanel(doc, { monthStart, days, selected, today, loading, error }) {
  const fragment = doc.createDocumentFragment();
  if (!monthStart) return fragment;

  const titleId = 'month-title';
  const head = el(
    doc,
    'div',
    { class: 'month-head' },
    el(doc, 'button', {
      type: 'button',
      class: 'month-nav is-prev',
      'data-month-step': '-1',
      'aria-label': 'Предыдущий месяц',
      text: '‹',
    }),
    el(doc, 'p', { id: titleId, class: 'month-title', text: capitalize(formatMonth(monthStart)) }),
    el(doc, 'button', {
      type: 'button',
      class: 'month-nav is-next',
      'data-month-step': '1',
      'aria-label': 'Следующий месяц',
      text: '›',
    }),
    el(doc, 'a', { class: 'month-today', href: '/', 'data-nav': true, text: 'Сегодня' }),
  );

  fragment.append(head);

  if (loading) {
    fragment.append(
      el(doc, 'p', { class: 'month-status', role: 'status', 'aria-live': 'polite', text: 'Загрузка месяца…' }),
    );
    return fragment;
  }

  if (error) {
    fragment.append(el(doc, 'p', { class: 'month-status', role: 'alert', text: 'Не удалось загрузить месяц.' }));
    return fragment;
  }

  const lead = weekdayOf(monthStart);
  const total = lead + days.length;
  const trail = (7 - (total % 7)) % 7;

  const cells = [];
  for (let index = 0; index < lead; index += 1) {
    cells.push(el(doc, 'span', { class: 'month-day is-blank', 'aria-hidden': 'true' }));
  }
  for (const day of days) {
    cells.push(
      el(
        doc,
        'a',
        {
          class: dayClasses(day, { selected, today }),
          href: `/day/${day.date}`,
          'data-nav': true,
          'data-date': day.date,
          'aria-current': day.date === selected ? 'date' : null,
          'aria-label': ariaFor(day),
        },
        el(doc, 'span', { class: 'month-day-number', text: String(Number(day.date.slice(8, 10))) }),
        el(doc, 'span', { class: 'month-day-dot', 'aria-hidden': 'true' }),
      ),
    );
  }
  for (let index = 0; index < trail; index += 1) {
    cells.push(el(doc, 'span', { class: 'month-day is-blank', 'aria-hidden': 'true' }));
  }

  fragment.append(
    el(
      doc,
      'div',
      { class: 'month-weekdays', 'aria-hidden': 'true' },
      ...WEEKDAYS.map((label) => el(doc, 'span', { text: label })),
    ),
    el(doc, 'div', { class: 'month-grid', role: 'grid', 'aria-labelledby': titleId }, ...cells),
  );

  return fragment;
}
