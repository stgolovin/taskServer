import { addDays, startOfWeek } from '../lib/dates.js';
import { createDayView } from '../lib/day-view.js';
import { isUnauthorized, toUiError } from '../lib/ui-error.js';

export function createDayScreen({ doc, client, store, dispatch, handleUnauthorized }) {
  async function load(date) {
    dispatch({ type: 'day/loadStarted' });
    try {
      const day = await client.days.getDay(date);
      const weekStart = startOfWeek(day.date);
      const weekDays = await client.days.getRange(weekStart, addDays(weekStart, 6));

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

  const dayView = createDayView(doc, {
    onProgress: (id, delta) => void mutate(() => client.days.setProgress(id, delta)),
    onSkip: (id) => void mutate(() => client.days.skip(id)),
    onUnskip: (id) => void mutate(() => client.days.unskip(id)),
    onDeleteInstance: (id) => void mutate(() => client.days.deleteInstance(id)),
    onStopSeriesFrom: (seriesId, date) => void mutate(() => client.days.stopSeries(seriesId, date)),
    onWeekToggle: (id, status) => void mutate(() => client.days.setWeekStatus(id, status)),
    onAdd: (date, body) => void addTask(date, body),
  });

  function render(state) {
    dayView.render(state);
  }

  return { load, render };
}
