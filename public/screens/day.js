import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek } from '../lib/dates.js';
import { createDayView } from '../lib/day-view.js';
import { isUnauthorized, toUiError } from '../lib/ui-error.js';

export function createDayScreen({ doc, client, store, dispatch, handleUnauthorized }) {
  async function load(date) {
    dispatch({ type: 'day/loadStarted' });
    try {
      const weekStart = startOfWeek(date);
      const [day, weekDays] = await Promise.all([
        client.days.getDay(date),
        client.days.getRange(weekStart, addDays(weekStart, 6)),
      ]);

      dispatch({
        type: 'day/loaded',
        day: { ...day, canPlan: day.date >= day.today },
        weekDays,
        weekEditable: weekStart === startOfWeek(day.today),
      });
    } catch (error) {
      if (isUnauthorized(error)) return handleUnauthorized();
      dispatch({ type: 'day/loadFailed', error: toUiError(error) });
    }
  }

  async function reload() {
    const { day } = store.getState();
    if (day.date) await load(day.date);
  }

  function reportMonthError(error) {
    if (isUnauthorized(error)) {
      void handleUnauthorized();
      return;
    }
    dispatch({ type: 'day/monthLoadFailed', error: toUiError(error) });
  }

  async function loadMonth(start) {
    dispatch({ type: 'day/monthLoadStarted', start });
    try {
      const days = await client.days.getRange(start, endOfMonth(start));
      dispatch({ type: 'day/monthLoaded', start, days });
    } catch (error) {
      reportMonthError(error);
    }
  }

  function toggleMonth() {
    const { month, date, today } = store.getState().day;
    if (month.open) {
      dispatch({ type: 'day/monthClosed' });
      return;
    }
    const start = startOfMonth(date ?? today);
    void loadMonth(start);
  }

  function stepMonth(step) {
    const { month } = store.getState().day;
    if (!month.start) return;
    void loadMonth(addMonths(month.start, step));
  }

  function closeMonth() {
    dispatch({ type: 'day/monthClosed' });
  }

  function reportError(error, scope = 'page') {
    if (isUnauthorized(error)) {
      void handleUnauthorized();
      return;
    }
    dispatch({ type: 'day/setError', error: toUiError(error), scope });
  }

  async function mutate(action) {
    dispatch({ type: 'day/clearError' });
    try {
      await action();
      await reload();
    } catch (error) {
      reportError(error);
    }
  }

  async function moveTask(id, date) {
    dispatch({ type: 'day/clearError' });
    try {
      await client.days.move(id, date);
      await reload();
    } catch (error) {
      reportError(error);
    }
  }

  async function addTask(date, body) {
    const title = (body.title ?? '').trim();
    if (!title) return;

    dispatch({ type: 'day/clearError' });
    try {
      await client.days.createTask(date, { ...body, title });
      dayView.resetForm();
      await reload();
    } catch (error) {
      reportError(error, 'form');
    }
  }

  async function editSeries(seriesId, patch) {
    dispatch({ type: 'day/clearError' });
    try {
      await client.days.updateSeries(seriesId, patch);
      await reload();
    } catch (error) {
      reportError(error);
    }
  }

  const dayView = createDayView(doc, {
    onProgress: (id, delta) => void mutate(() => client.days.setProgress(id, delta)),
    onSkip: (id) => void mutate(() => client.days.skip(id)),
    onUnskip: (id) => void mutate(() => client.days.unskip(id)),
    onDeleteInstance: (id) => void mutate(() => client.days.deleteInstance(id)),
    onStopSeriesFrom: (seriesId, date) => void mutate(() => client.days.stopSeries(seriesId, date)),
    onWeekToggle: (id, status) => void mutate(() => client.days.setWeekStatus(id, status)),
    onAdd: (date, body) => void addTask(date, body),
    onEditSeries: (seriesId, patch) => void editSeries(seriesId, patch),
    onMove: (id, date) => void moveTask(id, date),
    onMonthToggle: () => toggleMonth(),
    onMonthStep: (step) => stepMonth(step),
    onMonthClose: () => closeMonth(),
  });

  function render(state) {
    dayView.render(state);
  }

  return { load, render };
}
