import { addDays, formatDay, formatWeekday } from './dates.js';
import { el } from './dom.js';
import { normalizeReminderInput } from './reminder-time.js';

export function capitalizeDay(date) {
  const label = formatDay(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export const TIME_OF_DAY_GROUPS = Object.freeze([
  { value: 'morning', label: 'Утро' },
  { value: 'day', label: 'День' },
  { value: 'evening', label: 'Вечер' },
  { value: null, label: 'Без времени' },
]);

export function groupTasksByTimeOfDay(tasks) {
  const groups = TIME_OF_DAY_GROUPS.map((group) => ({ ...group, tasks: [] }));
  for (const task of tasks) {
    const group = groups.find((item) => item.value === (task.timeOfDay ?? null)) ?? groups.at(-1);
    group.tasks.push(task);
  }
  return groups.filter((group) => group.tasks.length > 0);
}

/**
 * Grouped task list items when at least one task has a time of day. Returns
 * null when every task is ungrouped, so callers keep the flat list.
 */
export function renderTaskGroups(doc, tasks, renderTask, { listClass = 'tasks' } = {}) {
  const grouped = tasks.some((task) =>
    TIME_OF_DAY_GROUPS.some((group) => group.value && group.value === task.timeOfDay),
  );
  if (!grouped) return null;

  return groupTasksByTimeOfDay(tasks).map((group) =>
    el(
      doc,
      'li',
      { class: 'task-group' },
      el(doc, 'h4', { class: 'task-group-title', text: group.label }),
      el(doc, 'ul', { class: `${listClass} task-group-list` }, ...group.tasks.map((task) => renderTask(task))),
    ),
  );
}

export function dayStateText({ loading, summary, isClosed }) {
  if (loading) return 'Загрузка…';
  if (!summary || summary.total === 0) return 'нет заданий';
  if (isClosed) return 'день закрыт';
  return `осталось ${summary.open}`;
}

/**
 * Seven-day strip. `hrefFor(date)` lets the caller build either
 * `/day/:date` (user) or `/admin/users/:id?date=:date` (admin).
 * Returns a fragment so it can live inside an existing <nav>.
 */
export function renderWeekStrip(doc, { weekDays, selected, today, hrefFor, todayHref }) {
  if (!weekDays || weekDays.length === 0) return doc.createDocumentFragment();

  const first = weekDays[0].date;
  const grid = el(
    doc,
    'div',
    { class: 'week-days' },
    ...weekDays.map((day) => {
      const classes = ['week-day'];
      if (day.status === 'closed') classes.push('is-closed');
      if (day.status === 'open') classes.push('is-open');
      if (day.date === today) classes.push('is-today');
      if (day.date === selected) classes.push('is-selected');

      return el(
        doc,
        'a',
        {
          class: classes.join(' '),
          href: hrefFor(day.date),
          'data-nav': true,
          'aria-current': day.date === selected ? 'date' : null,
          'aria-label': `${formatDay(day.date)}: ${
            day.status === 'closed' ? 'закрыт' : day.status === 'open' ? `осталось ${day.open}` : 'нет заданий'
          }`,
        },
        el(doc, 'span', { class: 'week-day-name', text: formatWeekday(day.date) }),
        el(doc, 'span', { class: 'week-day-number', text: String(Number(day.date.slice(8, 10))) }),
        el(doc, 'span', { class: 'week-day-dot', 'aria-hidden': 'true' }),
      );
    }),
  );

  const fragment = doc.createDocumentFragment();
  fragment.append(
    el(doc, 'a', {
      class: 'week-nav is-prev',
      href: hrefFor(addDays(first, -7)),
      'data-nav': true,
      'aria-label': 'Предыдущая неделя',
      text: '←',
    }),
    grid,
    el(doc, 'a', {
      class: 'week-nav is-next',
      href: hrefFor(addDays(first, 7)),
      'data-nav': true,
      'aria-label': 'Следующая неделя',
      text: '→',
    }),
    el(doc, 'a', {
      class: 'week-today',
      href: todayHref ?? hrefFor(today),
      'data-nav': true,
      text: 'Сегодня',
    }),
  );
  return fragment;
}

function staticCheck(doc, task) {
  const done = task.status === 'closed';
  return el(doc, 'span', {
    class: `check static${done ? ' done' : ''}`,
    title: done ? 'выполнено' : 'не выполнено',
    'aria-hidden': 'true',
  });
}

function progressBar(doc, task) {
  const target = Math.max(1, Number(task.targetCount) || 1);
  const progress = Math.min(target, Math.max(0, Number(task.progress) || 0));
  const percent = Math.round((progress / target) * 100);
  const bar = el(
    doc,
    'span',
    {
      class: 'task-progress',
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': String(target),
      'aria-valuenow': String(progress),
      'aria-label': `Выполнено ${progress} из ${target}`,
    },
    el(doc, 'span', { class: 'task-progress-fill', 'aria-hidden': 'true' }),
  );
  bar.firstElementChild.style.width = `${percent}%`;
  return bar;
}

function progressLabel(doc, task) {
  if (task.targetCount <= 1) return null;
  const done = task.status === 'closed';
  return el(doc, 'span', {
    class: 'task-progress-label',
    text: `${task.progress} из ${task.targetCount}${done ? ' · выполнено' : ''}`,
  });
}

function counterControls(doc, task) {
  return el(
    doc,
    'div',
    { class: 'counter' },
    el(doc, 'button', {
      type: 'button',
      class: 'counter-btn',
      'data-action': 'progress',
      'data-delta': '-1',
      disabled: task.progress <= 0,
      'aria-label': 'Минус одно выполнение',
      text: '−',
    }),
    el(doc, 'button', {
      type: 'button',
      class: 'counter-btn',
      'data-action': 'progress',
      'data-delta': '1',
      disabled: task.status === 'closed',
      'aria-label': 'Плюс одно выполнение',
      text: '+',
    }),
  );
}

function controlFor(doc, task, editable) {
  if (task.status === 'skipped') return staticCheck(doc, task);
  if (!editable) return staticCheck(doc, task);

  if (task.targetCount === 1) {
    const closed = task.status === 'closed';
    return el(doc, 'button', {
      type: 'button',
      class: `check check-button${closed ? ' done' : ''}`,
      'data-action': 'toggle',
      'data-status': task.status,
      'aria-pressed': closed ? 'true' : 'false',
      title: closed ? 'выполнено' : 'отметить выполненным',
      'aria-label': closed ? `Переоткрыть «${task.title}»` : `Отметить «${task.title}»`,
    });
  }

  // Counter tasks have one visual check on the left and − / + in the tail.
  return staticCheck(doc, task);
}

function deleteControls(doc, task, { deletingTaskId, today }) {
  if (deletingTaskId !== task.id) return null;

  const actions = el(doc, 'div', { class: 'actions' });

  if (task.recurrenceType === 'once') {
    actions.append(
      el(doc, 'button', { type: 'button', class: 'action danger', 'data-action': 'delete-instance', text: 'Удалить' }),
      el(doc, 'button', { type: 'button', class: 'action', 'data-action': 'cancel-delete', text: 'Отмена' }),
    );
    return actions;
  }

  actions.append(
    el(doc, 'button', {
      type: 'button',
      class: 'action danger',
      'data-action': 'delete-instance',
      text: today ? 'Только сегодня' : 'Только этот день',
    }),
    el(doc, 'button', { type: 'button', class: 'action danger', 'data-action': 'stop-series-from', text: 'Вся серия' }),
    el(doc, 'button', { type: 'button', class: 'action', 'data-action': 'cancel-delete', text: 'Отмена' }),
  );
  return actions;
}

function deleteButton(doc) {
  return el(doc, 'button', {
    type: 'button',
    class: 'action icon',
    'data-action': 'delete-request',
    title: 'удалить задание',
    'aria-label': 'удалить задание',
    text: '×',
  });
}

function moveButton(doc) {
  return el(doc, 'button', {
    type: 'button',
    class: 'action icon',
    'data-action': 'move-request',
    title: 'перенести задание',
    'aria-label': 'перенести задание',
    text: '↗',
  });
}

function editButton(doc) {
  return el(doc, 'button', {
    type: 'button',
    class: 'action icon',
    'data-action': 'edit-request',
    title: 'изменить задание',
    'aria-label': 'изменить задание',
    text: '✎',
  });
}

function timeOfDayOptions(doc, current) {
  return [
    ['', 'без времени'],
    ['morning', 'утро'],
    ['day', 'день'],
    ['evening', 'вечер'],
  ].map(([value, label]) => el(doc, 'option', { value, text: label, selected: (current ?? '') === value }));
}

function editForm(doc, task, { error = null } = {}) {
  const reminder = el(doc, 'input', {
    name: 'reminder',
    type: 'text',
    inputmode: 'numeric',
    maxlength: '5',
    autocomplete: 'off',
    placeholder: 'ЧЧ:ММ',
    title: 'Пусто — без напоминания',
    'aria-label': 'Время напоминания (ЧЧ:ММ, пусто — без напоминания)',
    value: task.reminderTime ?? '',
  });
  normalizeReminderInput(reminder);

  const form = el(
    doc,
    'form',
    { class: 'edit-form', dataset: { editForm: '', seriesId: task.seriesId }, autocomplete: 'off' },
    el(
      doc,
      'label',
      { class: 'form-field grow' },
      'Задание',
      el(doc, 'input', {
        name: 'title',
        type: 'text',
        maxlength: '200',
        value: task.title,
        required: true,
      }),
    ),
    el(
      doc,
      'label',
      { class: 'form-field small-field' },
      'Цель',
      el(doc, 'input', {
        name: 'target',
        type: 'number',
        inputmode: 'numeric',
        min: '1',
        max: '10',
        value: String(task.targetCount),
      }),
    ),
    el(
      doc,
      'label',
      { class: 'form-field grow' },
      'Заметка',
      el(doc, 'input', {
        name: 'note',
        type: 'text',
        maxlength: '500',
        placeholder: 'необязательно',
        value: task.note ?? '',
      }),
    ),
    el(doc, 'label', { class: 'form-field' }, 'Напомнить в', reminder),
    el(
      doc,
      'label',
      { class: 'form-field' },
      'Время дня',
      el(doc, 'select', { name: 'timeOfDay' }, ...timeOfDayOptions(doc, task.timeOfDay)),
    ),
    el(
      doc,
      'div',
      { class: 'edit-form-actions' },
      el(doc, 'button', { type: 'submit', class: 'action', text: 'Сохранить' }),
      el(doc, 'button', { type: 'button', class: 'action', 'data-action': 'cancel-edit', text: 'Отмена' }),
    ),
  );
  if (error) form.append(el(doc, 'p', { class: 'form-error', role: 'alert', text: error }));
  return form;
}

/** A quiet clock marker next to the title: the task has an active reminder. */
function reminderBadge(doc, time) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const circle = doc.createElementNS(NS, 'circle');
  circle.setAttribute('cx', '8');
  circle.setAttribute('cy', '8');
  circle.setAttribute('r', '5.2');
  circle.setAttribute('fill', 'none');
  circle.setAttribute('stroke', 'currentColor');
  circle.setAttribute('stroke-width', '1.1');

  const hands = doc.createElementNS(NS, 'path');
  hands.setAttribute('d', 'M8 5.2V8l2 1.2');
  hands.setAttribute('fill', 'none');
  hands.setAttribute('stroke', 'currentColor');
  hands.setAttribute('stroke-width', '1.1');
  hands.setAttribute('stroke-linecap', 'round');
  hands.setAttribute('stroke-linejoin', 'round');

  svg.append(circle, hands);

  return el(
    doc,
    'span',
    { class: 'task-reminder', title: `Напоминание в ${time}`, 'aria-label': `Напоминание в ${time}` },
    svg,
    el(doc, 'span', { text: time }),
  );
}

function moveForm(doc, task, { today, error = null }) {
  const input = el(doc, 'input', {
    id: `move-date-${task.id}`,
    type: 'date',
    min: today,
    required: true,
    'aria-label': 'Новая дата',
  });
  const form = el(
    doc,
    'form',
    { class: 'move-form', dataset: { moveTaskId: task.id }, 'data-move-form': task.id, autocomplete: 'off' },
    el(doc, 'label', { for: `move-date-${task.id}`, text: 'Перенести на' }),
    input,
    el(doc, 'button', { type: 'submit', class: 'action', text: 'Перенести' }),
    el(doc, 'button', { type: 'button', class: 'action', 'data-action': 'cancel-move', text: 'Отмена' }),
  );
  if (error) form.append(el(doc, 'p', { class: 'form-error', role: 'alert', text: error }));
  return form;
}

export function renderTaskRow(
  doc,
  task,
  {
    editable = false,
    future = false,
    deletable = false,
    deletingTaskId = null,
    movingTaskId = null,
    moveError = null,
    editingTaskId = null,
    editError = null,
    today = false,
    todayDate = null,
    movable = false,
  } = {},
) {
  const item = el(doc, 'li', {
    class: ['task', task.status === 'closed' ? 'is-done' : '', task.status === 'skipped' ? 'is-skipped' : '']
      .filter(Boolean)
      .join(' '),
    dataset: { taskId: task.id, seriesId: task.seriesId },
  });

  item.append(controlFor(doc, task, editable));
  const titleCell = el(
    doc,
    'span',
    { class: 'task-title-cell' },
    el(doc, 'span', { class: 'title', text: task.title }),
  );
  if (task.reminderTime) titleCell.append(reminderBadge(doc, task.reminderTime));
  if (task.status !== 'skipped') {
    titleCell.append(progressBar(doc, task));
    const label = progressLabel(doc, task);
    if (label) titleCell.append(label);
  }
  if (task.note) titleCell.append(el(doc, 'span', { class: 'task-note', text: task.note }));
  item.append(titleCell);

  if (editingTaskId === task.id) {
    item.append(editForm(doc, task, { error: editError }));
    return item;
  }

  if (movingTaskId === task.id) {
    item.append(moveForm(doc, task, { today: todayDate, error: moveError }));
    return item;
  }

  const deleting = deletingTaskId === task.id;
  const tail = el(doc, 'div', { class: 'task-tail' });

  if (task.status === 'skipped') {
    tail.append(el(doc, 'span', { class: 'muted small', text: 'пропущено' }));

    if (deleting) {
      tail.append(deleteControls(doc, task, { deletingTaskId, today }));
    } else if (deletable || editable) {
      tail.append(
        el(
          doc,
          'div',
          { class: 'actions' },
          editable || future ? editButton(doc) : null,
          editable
            ? el(doc, 'button', { type: 'button', class: 'action', 'data-action': 'unskip', text: 'Вернуть' })
            : null,
          deletable ? deleteButton(doc) : null,
        ),
      );
    }

    item.append(tail);
    return item;
  }

  if (!future && !editable) {
    if (task.targetCount === 1) {
      tail.append(
        el(doc, 'span', {
          class: 'muted small',
          text: task.status === 'closed' ? 'выполнено' : `осталось ${task.targetCount - task.progress}`,
        }),
      );
    }
    if (tail.childElementCount) item.append(tail);
    return item;
  }

  if (!deleting && editable && task.targetCount > 1) tail.append(counterControls(doc, task));

  let actions;
  if (deleting) {
    actions = deleteControls(doc, task, { deletingTaskId, today });
  } else if (future) {
    const controls = [editButton(doc), movable ? moveButton(doc) : null, deletable ? deleteButton(doc) : null].filter(
      Boolean,
    );
    actions = controls.length > 0 ? el(doc, 'div', { class: 'actions' }, ...controls) : null;
  } else {
    const controls = [
      editButton(doc),
      task.status === 'open'
        ? el(doc, 'button', {
            type: 'button',
            class: 'action icon',
            'data-action': 'skip',
            title: 'пропустить задание',
            'aria-label': 'пропустить задание',
            text: '→',
          })
        : null,
      movable ? moveButton(doc) : null,
      deletable ? deleteButton(doc) : null,
    ].filter(Boolean);
    actions = el(doc, 'div', { class: 'actions' }, ...controls);
  }

  if (actions) tail.append(actions);
  if (tail.childElementCount) item.append(tail);
  return item;
}

export function renderWeeklyGoalRow(doc, goal, { editable = false } = {}) {
  const closed = goal.status === 'closed';
  const check = editable
    ? el(doc, 'button', {
        type: 'button',
        class: `check check-button${closed ? ' done' : ''}`,
        'data-action': 'week-toggle',
        'data-status': goal.status,
        'aria-pressed': closed ? 'true' : 'false',
        'aria-label': goal.title,
      })
    : el(doc, 'span', { class: `check static${closed ? ' done' : ''}`, 'aria-hidden': 'true' });

  return el(
    doc,
    'li',
    { class: `task${closed ? ' is-done' : ''}`, dataset: { weekId: goal.id } },
    check,
    el(doc, 'span', { class: 'title', text: goal.title }),
    el(doc, 'span', {
      class: 'muted small',
      text: closed ? 'на неделе сделано' : 'цель недели',
    }),
  );
}

export function renderDayHeader(doc, { date, stateText, timeZone, readOnly = false }) {
  return el(
    doc,
    'div',
    { class: 'day-head' },
    el(doc, 'h3', { class: 'day-title', text: capitalizeDay(date) }),
    el(doc, 'p', { class: 'day-state', text: stateText }),
    timeZone
      ? el(doc, 'p', { class: 'meta day-zone', text: `${timeZone}${readOnly ? ' · только просмотр' : ''}` })
      : null,
  );
}
