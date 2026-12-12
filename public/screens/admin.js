import { renderAdminList, renderAdminUser } from '../lib/admin-view.js';
import { addDays, isValidDate, startOfWeek, todayIn } from '../lib/dates.js';
import { enhancePasswordFields } from '../lib/password-field.js';
import { isUnauthorized, toUiError } from '../lib/ui-error.js';

export function createAdminScreen({ doc, client, dispatch, store, handleUnauthorized, section, getRoute, now, win }) {
  function setStatus(text, kind) {
    const status = doc.getElementById('admin-status');
    status.textContent = text;
    if (kind) status.dataset.kind = kind;
    else delete status.dataset.kind;
  }

  function renderContent() {
    const content = doc.getElementById('admin-content');
    const admin = store.getState().admin;

    if (getRoute().name === 'adminUser') {
      if (admin.user) {
        content.replaceChildren(
          renderAdminUser(doc, {
            user: admin.user,
            calendar: admin.calendar,
            calendarLoading: admin.calendarLoading,
          }),
        );
        enhancePasswordFields(content);
      }
      return;
    }

    content.replaceChildren(renderAdminList(doc, admin));
    enhancePasswordFields(content);
  }

  async function loadUsers() {
    dispatch({ type: 'admin/clear' });
    dispatch({ type: 'admin/loadStarted' });

    try {
      const { users, pagination } = await client.admin.listUsers({ limit: 100 });
      dispatch({ type: 'admin/loaded', users, total: pagination?.total ?? users.length });
      renderContent();
      setStatus('');
    } catch (error) {
      if (isUnauthorized(error)) return handleUnauthorized();
      dispatch({ type: 'admin/loadFailed', error: toUiError(error) });
      setStatus(toUiError(error).message, 'error');
    }
  }

  async function loadUser(id) {
    dispatch({ type: 'admin/clear' });
    dispatch({ type: 'admin/loadStarted' });

    try {
      const user = await client.admin.getUser(id);
      dispatch({ type: 'admin/userLoaded', user });

      const requested = new URL(win.location.href).searchParams.get('date');
      const today = todayIn(user.timezone ?? 'UTC', now());
      const date = requested && isValidDate(requested) ? requested : today;

      if (requested && !isValidDate(requested)) {
        win.history.replaceState({}, '', `/admin/users/${id}?date=${today}`);
      }

      dispatch({ type: 'admin/calendarStarted' });
      renderContent();

      const weekStart = startOfWeek(date);
      const [day, weekDays] = await Promise.all([
        client.admin.getUserDay(id, date),
        client.admin.getUserDays(id, weekStart, addDays(weekStart, 6)),
      ]);

      dispatch({
        type: 'admin/calendarLoaded',
        calendar: {
          date: day?.date ?? date,
          today,
          weekDays,
          tasks: day?.tasks ?? [],
          weeklyGoals: day?.weeklyGoals ?? [],
          summary: day?.summary ?? { total: 0, closed: 0, skipped: 0, open: 0 },
          isClosed: Boolean(day?.isClosed),
        },
      });
      renderContent();
      setStatus('');
    } catch (error) {
      if (isUnauthorized(error)) return handleUnauthorized();
      const uiError = toUiError(error);
      dispatch({ type: 'admin/loadFailed', error: uiError });
      dispatch({ type: 'admin/calendarFailed', error: uiError });
      renderContent();
      setStatus(uiError.message, 'error');
    }
  }

  function showList() {
    section.hidden = false;
    doc.getElementById('admin-heading').textContent = 'Пользователи';
    setStatus('');
    void loadUsers();
  }

  function showUser(id) {
    section.hidden = false;
    doc.getElementById('admin-heading').textContent = 'Пользователь';
    setStatus('');
    void loadUser(id);
  }

  doc.getElementById('admin-content').addEventListener('submit', async (event) => {
    const form = event.target.closest?.('form#create-user');
    if (!form) return;
    event.preventDefault();

    const username = form.elements.namedItem('username')?.value.trim() ?? '';
    const password = form.elements.namedItem('password')?.value ?? '';

    try {
      await client.admin.createUser(username, password);
      form.reset();
      await loadUsers();
      setStatus('Пользователь создан.', 'ok');
    } catch (error) {
      setStatus(toUiError(error).message, 'error');
    }
  });

  doc.getElementById('admin-content').addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-action="disable"], [data-action="enable"]');
    if (!button) return;

    const userId = button.dataset.userId;
    const status = button.dataset.action === 'disable' ? 'disabled' : 'active';

    try {
      await client.admin.setStatus(userId, status);
      await loadUser(userId);
      setStatus(status === 'disabled' ? 'Пользователь отключён.' : 'Пользователь включён.', 'ok');
    } catch (error) {
      setStatus(toUiError(error).message, 'error');
    }
  });

  function renderState(admin, routeName) {
    if ((routeName === 'admin' || routeName === 'adminUser') && admin.loading) {
      setStatus('Загрузка…', 'muted');
    }
  }

  return { showList, showUser, renderState };
}
