import {
  capitalizeDay,
  dayStateText,
  renderTaskGroups,
  renderTaskRow,
  renderWeekStrip,
  renderWeeklyGoalRow,
} from './day-render.js';
import { weekdayOf } from './dates.js';
import { renderMonthPanel } from './month-view.js';
import { el } from './dom.js';
import { normalizeReminderInput, parseReminderTime } from './reminder-time.js';

const REPEAT_OPTIONS = [
  ['once', 'один раз'],
  ['daily', 'каждый день'],
  ['weekly', 'дни недели'],
  ['every_n_days', 'каждые N дней'],
  ['weekly_flexible', 'раз в неделю'],
];

const WEEKDAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const SHORT_WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const TEMPLATES = [
  { label: 'Читать 20 мин', title: 'Читать 20 минут', targetCount: 1, timeOfDay: 'evening' },
  { label: 'Вода 8 стаканов', title: 'Пить воду', targetCount: 8, timeOfDay: 'day' },
  { label: 'Зарядка', title: 'Зарядка', targetCount: 1, timeOfDay: 'morning' },
  { label: 'Прогулка', title: 'Прогулка', targetCount: 1, timeOfDay: 'day' },
  { label: 'Медитация', title: 'Медитация', targetCount: 1, timeOfDay: 'morning' },
];

function option(doc, value, label) {
  return el(doc, 'option', { value, text: label });
}

function skeletonTask(doc) {
  return el(
    doc,
    'li',
    { class: 'task skeleton', 'aria-hidden': 'true' },
    el(doc, 'span', { class: 'skeleton-dot' }),
    el(doc, 'span', { class: 'skeleton-line' }),
  );
}

function skeletonWeek(doc) {
  return el(
    doc,
    'div',
    { class: 'week-days' },
    ...Array.from({ length: 7 }, () => el(doc, 'span', { class: 'week-day skeleton', 'aria-hidden': 'true' })),
  );
}

export function createDayView(doc, handlers = {}) {
  const strip = doc.getElementById('week-strip');
  const title = doc.getElementById('day-title');
  const stateText = doc.getElementById('day-state');
  const status = doc.getElementById('day-status');
  const list = doc.getElementById('day-list');
  const weeklyBlock = doc.getElementById('weekly-block');
  const weeklyList = doc.getElementById('weekly-list');
  const formWrap = doc.getElementById('add-task-wrap');
  const pastNote = doc.getElementById('past-note');
  const seal = doc.getElementById('day-seal');
  const monthToggle = doc.getElementById('month-toggle');
  const monthPanel = doc.getElementById('month-panel');

  let lastState = null;
  let renderedDate = null;
  let form = null;
  let formError = null;
  let toggle = null;
  let formOpen = false;
  let deleteTaskId = null;
  let movingTaskId = null;
  let moveError = null;
  let editingTaskId = null;
  let editError = null;
  let lastDate = null;
  let lastClosed = null;
  let sealTimer = null;

  function celebrate() {
    if (!seal) return;
    if (sealTimer) clearTimeout(sealTimer);
    seal.hidden = false;
    seal.classList.remove('is-visible');
    void seal.offsetWidth;
    seal.classList.add('is-visible');
    sealTimer = setTimeout(() => {
      seal.hidden = true;
      seal.classList.remove('is-visible');
      sealTimer = null;
    }, 1_600);
    sealTimer.unref?.();
  }

  function openForm() {
    if (!form || !toggle) return;
    formOpen = true;
    form.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    doc.getElementById('add-title')?.focus();
  }

  function closeForm({ focus = true } = {}) {
    if (!form || !toggle) return;
    formOpen = false;
    form.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (focus) toggle.focus();
  }

  function renderForm(date) {
    const titleInput = el(doc, 'input', {
      id: 'add-title',
      type: 'text',
      maxlength: '200',
      placeholder: 'Новое задание',
      'aria-label': 'Название задания',
      required: true,
    });

    const target = el(doc, 'input', {
      id: 'add-target',
      type: 'number',
      inputmode: 'numeric',
      min: '1',
      max: '10',
      value: '1',
      'aria-label': 'Сколько раз выполнить',
    });

    const note = el(doc, 'input', {
      id: 'add-note',
      type: 'text',
      maxlength: '500',
      placeholder: 'необязательно',
      'aria-label': 'Заметка к заданию',
    });

    const repeat = el(
      doc,
      'select',
      { id: 'add-repeat', 'aria-label': 'Повторение' },
      ...REPEAT_OPTIONS.map(([value, label]) => option(doc, value, label)),
    );

    const weekdayButtons = WEEKDAYS.map((label, index) =>
      el(doc, 'button', {
        type: 'button',
        class: 'weekday-chip',
        'data-weekday': String(index),
        'aria-label': label,
        title: label,
        'aria-pressed': 'false',
        text: SHORT_WEEKDAYS[index],
      }),
    );
    weekdayButtons[weekdayOf(date)].setAttribute('aria-pressed', 'true');
    for (const button of weekdayButtons) {
      button.addEventListener('click', () => {
        button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      });
    }

    const interval = el(doc, 'input', {
      id: 'add-interval',
      type: 'number',
      inputmode: 'numeric',
      min: '2',
      max: '365',
      value: '3',
      'aria-label': 'Интервал в днях',
    });

    const endDate = el(doc, 'input', { id: 'add-end-date', type: 'date', 'aria-label': 'Окончание серии' });
    const endCount = el(doc, 'input', {
      id: 'add-end-count',
      type: 'number',
      inputmode: 'numeric',
      min: '1',
      max: '1000',
      placeholder: 'N повторов',
      'aria-label': 'Число повторов',
    });
    const reminder = el(doc, 'input', {
      id: 'add-reminder',
      type: 'text',
      inputmode: 'numeric',
      maxlength: '5',
      autocomplete: 'off',
      placeholder: 'ЧЧ:ММ',
      'aria-label': 'Время напоминания (ЧЧ:ММ, пусто — без напоминания)',
    });
    normalizeReminderInput(reminder);

    const timeOfDay = el(
      doc,
      'select',
      { id: 'add-time-of-day', 'aria-label': 'Время дня' },
      option(doc, '', 'без времени'),
      option(doc, 'morning', 'утро'),
      option(doc, 'day', 'день'),
      option(doc, 'evening', 'вечер'),
    );

    const weekdaysField = el(
      doc,
      'fieldset',
      { class: 'form-field weekday-field', dataset: { field: 'weekly' } },
      el(doc, 'legend', { text: 'Дни недели' }),
      el(doc, 'div', { class: 'weekday-chips' }, ...weekdayButtons),
    );
    const intervalField = el(
      doc,
      'label',
      { class: 'form-field', dataset: { field: 'every_n_days' } },
      'Каждые',
      interval,
      'дней',
    );
    const reminderField = el(doc, 'label', { class: 'form-field' }, 'Напомнить в', reminder);
    const timeOfDayField = el(doc, 'label', { class: 'form-field' }, 'Время дня', timeOfDay);
    const noteField = el(doc, 'label', { class: 'form-field grow' }, 'Заметка', note);
    const endField = el(
      doc,
      'fieldset',
      { class: 'form-field end-field', dataset: { field: 'end' } },
      el(doc, 'legend', { text: 'Окончание (необязательно)' }),
      el(doc, 'label', { class: 'form-field' }, 'до даты', endDate),
      el(doc, 'label', { class: 'form-field' }, 'или после', endCount, 'раз'),
    );

    formError = el(doc, 'p', {
      id: 'add-task-error',
      class: 'form-error',
      role: 'alert',
      hidden: true,
    });

    const templateButtons = TEMPLATES.map((template) =>
      el(doc, 'button', {
        type: 'button',
        class: 'template-chip',
        'aria-label': `Шаблон: ${template.title}`,
        title: template.title,
        text: template.label,
      }),
    );
    for (const [index, button] of templateButtons.entries()) {
      button.addEventListener('click', () => {
        const template = TEMPLATES[index];
        titleInput.value = template.title;
        target.value = String(template.targetCount);
        repeat.value = 'daily';
        timeOfDay.value = template.timeOfDay;
        syncFields();
        titleInput.focus();
      });
    }
    const templatesRow = el(
      doc,
      'div',
      { class: 'add-templates' },
      el(doc, 'span', { class: 'add-templates-label', text: 'Шаблоны' }),
      ...templateButtons,
    );

    const formEl = el(
      doc,
      'form',
      { id: 'add-task', class: 'add-form', autocomplete: 'off' },
      templatesRow,
      el(doc, 'label', { class: 'form-field grow' }, 'Задание', titleInput),
      el(doc, 'label', { class: 'form-field small-field' }, 'Цель', target),
      noteField,
      el(doc, 'label', { class: 'form-field' }, 'Повторение', repeat),
      weekdaysField,
      intervalField,
      reminderField,
      timeOfDayField,
      endField,
      formError,
      el(doc, 'button', {
        type: 'submit',
        class: 'btn btn-ink',
        'aria-describedby': 'add-task-error',
        text: 'Добавить',
      }),
    );

    function syncFields() {
      const type = repeat.value;
      weekdaysField.hidden = type !== 'weekly';
      intervalField.hidden = type !== 'every_n_days';
      endField.hidden = type === 'once';
    }

    repeat.addEventListener('change', syncFields);
    syncFields();

    formEl.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeForm();
      }
    });

    formEl.addEventListener('submit', (event) => {
      event.preventDefault();
      const parsedReminder = parseReminderTime(reminder.value);
      if (!parsedReminder.ok) {
        formError.textContent = 'Время в формате ЧЧ:ММ';
        formError.hidden = false;
        return;
      }

      const body = {
        title: titleInput.value,
        targetCount: Number(target.value) || 1,
        recurrence: { type: repeat.value },
      };
      if (repeat.value === 'weekly') {
        const days = weekdayButtons
          .map((button, index) => (button.getAttribute('aria-pressed') === 'true' ? index : null))
          .filter((day) => day !== null);
        if (days.length === 0) {
          formError.textContent = 'Выберите хотя бы один день недели';
          formError.hidden = false;
          return;
        }
        if (days.length === 1) {
          body.recurrence.type = 'weekly';
          body.recurrence.weekday = days[0];
        } else {
          body.recurrence.type = 'weekly_days';
          body.recurrence.weekdays = days;
        }
      }
      if (repeat.value === 'every_n_days') body.recurrence.intervalDays = Number(interval.value);
      if (parsedReminder.value) body.reminderTime = parsedReminder.value;
      if (timeOfDay.value) body.timeOfDay = timeOfDay.value;
      if (note.value.trim()) body.note = note.value.trim();
      if (endDate.value) body.recurrence.endDate = endDate.value;
      if (endCount.value) body.recurrence.maxOccurrences = Number(endCount.value);
      handlers.onAdd?.(date, body);
    });

    return formEl;
  }

  function renderMonth(state) {
    if (!monthToggle || !monthPanel) return;
    const month = state.month ?? { open: false };
    const open = Boolean(month.open);
    const label = open ? 'Показать неделю' : 'Показать месяц';
    monthToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    monthToggle.setAttribute('aria-label', label);
    monthToggle.title = label;
    strip.hidden = open;
    monthPanel.hidden = !open;
    if (!open) return;

    const focusedStep = doc.activeElement?.closest?.('[data-month-step]')?.dataset.monthStep;
    monthPanel.replaceChildren(
      renderMonthPanel(doc, {
        monthStart: month.start,
        days: month.days,
        selected: state.date,
        today: state.today,
        loading: month.loading,
        error: month.error,
      }),
    );
    if (focusedStep) monthPanel.querySelector(`[data-month-step="${focusedStep}"]`)?.focus();
  }

  function render(state) {
    lastState = state;

    const formScopedError = state.errorScope === 'form' ? state.error : null;
    const pageError = state.errorScope === 'form' ? null : state.error;
    status.textContent = pageError?.message ?? '';
    status.dataset.kind = pageError ? 'error' : 'muted';

    if (formError) {
      const wasHidden = formError.hidden;
      formError.textContent = formScopedError?.message ?? '';
      formError.hidden = !formScopedError;
      if (formScopedError && wasHidden && formOpen) {
        formError.scrollIntoView?.({ block: 'nearest' });
      }
    }

    if (!state.date) {
      stateText.textContent = 'Загружаем…';
      list.setAttribute('aria-busy', 'true');
      strip.setAttribute('aria-busy', 'true');
      list.replaceChildren(skeletonTask(doc), skeletonTask(doc), skeletonTask(doc));
      strip.replaceChildren(skeletonWeek(doc));
      return;
    }
    list.removeAttribute('aria-busy');
    strip.removeAttribute('aria-busy');

    const closedNow = Boolean(state.summary?.total > 0 && state.summary.closed === state.summary.total);
    if (state.date !== lastDate) {
      lastDate = state.date;
      deleteTaskId = null;
      movingTaskId = null;
      moveError = null;
      editingTaskId = null;
      editError = null;
      lastClosed = state.loading ? null : closedNow;
      if (seal) {
        seal.hidden = true;
        seal.classList.remove('is-visible');
      }
    } else if (lastClosed === null) {
      if (!state.loading) lastClosed = closedNow;
    } else if (!state.loading && closedNow && !lastClosed) {
      celebrate();
    }
    if (!state.loading) lastClosed = closedNow;

    if (state.date !== renderedDate) {
      form = renderForm(state.date);
      form.hidden = true;
      toggle = el(doc, 'button', {
        id: 'add-task-toggle',
        type: 'button',
        class: 'btn add-toggle',
        'aria-expanded': 'false',
        'aria-controls': 'add-task',
        text: '+ Добавить задание',
      });
      toggle.addEventListener('click', () => (formOpen ? closeForm() : openForm()));
      formWrap.replaceChildren(toggle, form);
      renderedDate = state.date;
      formOpen = false;
    }

    if (!state.canPlan) closeForm({ focus: false });
    formWrap.hidden = !state.canPlan;
    pastNote.hidden = state.canPlan;
    const isYesterday = state.editable && !state.canPlan;
    pastNote.textContent = isYesterday
      ? 'Вчерашний день: можно исправить до конца сегодняшнего.'
      : 'Прошлый день — только просмотр.';
    pastNote.dataset.kind = isYesterday ? 'editable' : 'muted';

    title.textContent = capitalizeDay(state.date);
    stateText.textContent = dayStateText(state);
    renderMonth(state);

    strip.replaceChildren(
      renderWeekStrip(doc, {
        weekDays: state.weekDays,
        selected: state.date,
        today: state.today,
        hrefFor: (date) => `/day/${date}`,
        todayHref: '/',
      }),
    );

    const future = state.canPlan && state.date > state.today;
    const today = state.date === state.today;
    const deletable = future || (state.editable && today);
    const renderRow = (task) =>
      renderTaskRow(doc, task, {
        editable: state.editable,
        future,
        deletable,
        deletingTaskId: deleteTaskId,
        movingTaskId,
        moveError,
        editingTaskId,
        editError,
        today,
        todayDate: state.today,
        movable: task.status === 'open' && (today || future),
      });
    const groups = renderTaskGroups(doc, state.tasks, renderRow);
    list.replaceChildren(...(groups ?? state.tasks.map(renderRow)));

    weeklyBlock.hidden = state.weeklyGoals.length === 0;
    weeklyList.replaceChildren(
      ...state.weeklyGoals.map((goal) => renderWeeklyGoalRow(doc, goal, { editable: state.weekEditable })),
    );
  }

  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const item = button.closest('[data-task-id]');
    if (!item) return;

    const taskId = item.dataset.taskId;

    if (button.dataset.action === 'move-request') {
      movingTaskId = taskId;
      moveError = null;
      deleteTaskId = null;
      editingTaskId = null;
      render(lastState);
      return;
    }

    if (button.dataset.action === 'edit-request') {
      editingTaskId = taskId;
      editError = null;
      movingTaskId = null;
      moveError = null;
      deleteTaskId = null;
      render(lastState);
      return;
    }

    if (button.dataset.action === 'cancel-edit') {
      editingTaskId = null;
      editError = null;
      render(lastState);
      return;
    }

    if (button.dataset.action === 'cancel-move') {
      movingTaskId = null;
      moveError = null;
      render(lastState);
      return;
    }

    if (button.dataset.action === 'delete-request') {
      deleteTaskId = taskId;
      movingTaskId = null;
      editingTaskId = null;
      render(lastState);
      return;
    }

    if (button.dataset.action === 'cancel-delete') {
      deleteTaskId = null;
      render(lastState);
      return;
    }

    if (button.dataset.action === 'delete-instance') {
      deleteTaskId = null;
      handlers.onDeleteInstance?.(taskId);
      return;
    }

    if (button.dataset.action === 'stop-series-from') {
      const seriesId = item.dataset.seriesId;
      deleteTaskId = null;
      handlers.onStopSeriesFrom?.(seriesId, lastState.date);
      return;
    }

    if (button.dataset.action === 'unskip') {
      handlers.onUnskip?.(taskId);
      return;
    }
    switch (button.dataset.action) {
      case 'toggle':
        handlers.onProgress?.(taskId, button.dataset.status === 'closed' ? -1 : 1);
        break;
      case 'progress':
        handlers.onProgress?.(taskId, Number(button.dataset.delta));
        break;
      case 'skip':
        handlers.onSkip?.(taskId);
        break;
      default:
        break;
    }
  });

  monthToggle?.addEventListener('click', () => {
    handlers.onMonthToggle?.();
  });

  monthPanel?.addEventListener('click', (event) => {
    const button = event.target.closest?.('button[data-month-step]');
    if (!button) return;
    event.preventDefault();
    handlers.onMonthStep?.(Number(button.dataset.monthStep));
  });

  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !lastState?.month?.open) return;
    event.preventDefault();
    handlers.onMonthClose?.();
  });

  list.addEventListener('submit', (event) => {
    const editForm = event.target.closest?.('form[data-edit-form]');
    if (editForm) {
      event.preventDefault();
      const title = editForm.querySelector('[name=title]')?.value.trim();
      if (!title) {
        editError = 'Укажите название';
        render(lastState);
        return;
      }
      const targetCount = Number(editForm.querySelector('[name=target]')?.value) || 1;
      const parsedReminder = parseReminderTime(editForm.querySelector('[name=reminder]')?.value);
      if (!parsedReminder.ok) {
        editError = 'Время в формате ЧЧ:ММ';
        render(lastState);
        return;
      }
      editingTaskId = null;
      editError = null;
      handlers.onEditSeries?.(editForm.dataset.seriesId, {
        title,
        targetCount,
        reminderTime: parsedReminder.value,
        timeOfDay: editForm.querySelector('[name=timeOfDay]')?.value || null,
        note: editForm.querySelector('[name=note]')?.value.trim() || null,
      });
      return;
    }

    const form = event.target.closest?.('form[data-move-form]');
    if (!form) return;
    event.preventDefault();
    const date = form.querySelector('input[type=date]')?.value;
    if (!date) {
      moveError = 'Выберите дату';
      render(lastState);
      return;
    }
    const taskId = form.dataset.moveTaskId;
    movingTaskId = null;
    moveError = null;
    handlers.onMove?.(taskId, date);
  });

  weeklyList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action="week-toggle"]');
    if (!button) return;
    const item = button.closest('[data-week-id]');
    if (!item) return;
    const next = button.dataset.status === 'closed' ? 'open' : 'closed';
    handlers.onWeekToggle?.(item.dataset.weekId, next);
  });

  return {
    render,
    resetForm() {
      form?.reset();
      closeForm();
    },
    setStatus(text, kind = 'muted') {
      status.textContent = text;
      status.dataset.kind = kind;
    },
  };
}
