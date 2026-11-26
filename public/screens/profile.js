import { el } from '../lib/dom.js';
import { isUnauthorized, toUiError } from '../lib/ui-error.js';

export function createProfileScreen({ doc, client, dispatch, store, handleUnauthorized, section }) {
  function setStatus(id, text, kind) {
    const status = doc.getElementById(id);
    status.textContent = text;
    if (kind) status.dataset.kind = kind;
    else delete status.dataset.kind;
  }

  const setProfileStatus = (text, kind) => setStatus('profile-status', text, kind);
  const setTimezoneStatus = (text, kind) => setStatus('timezone-status', text, kind);

  function populateTimezones(selected) {
    const zones =
      typeof Intl.supportedValuesOf === 'function'
        ? Intl.supportedValuesOf('timeZone')
        : ['UTC', 'Asia/Saigon', 'Europe/Berlin'];
    const select = doc.getElementById('timezone');
    select.replaceChildren(...zones.map((zone) => el(doc, 'option', { value: zone, text: zone })));
    select.value = zones.includes(selected) ? selected : 'UTC';
  }

  function show() {
    section.hidden = false;
    const { user } = store.getState().auth;
    doc.getElementById('profile-username').textContent = user?.username ?? '';
    doc.getElementById('password-form').reset();
    populateTimezones(user?.timezone ?? 'UTC');
    setProfileStatus('');
    setTimezoneStatus('');
  }

  doc.getElementById('password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const currentPassword = doc.getElementById('current-password').value;
    const newPassword = doc.getElementById('new-password').value;

    setProfileStatus('Сохраняем…', 'muted');
    try {
      await client.auth.changePassword(currentPassword, newPassword);
      doc.getElementById('password-form').reset();
      setProfileStatus('Пароль обновлён. Остальные сессии завершены.', 'ok');
    } catch (error) {
      const uiError = toUiError(error);
      if (isUnauthorized(error) && uiError.code !== 'invalid_password') {
        void handleUnauthorized();
        return;
      }
      setProfileStatus(uiError.message, 'error');
    }
  });

  doc.getElementById('timezone-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const timezone = doc.getElementById('timezone').value;

    setTimezoneStatus('Сохраняем…', 'muted');
    try {
      const user = await client.auth.updateTimezone(timezone);
      dispatch({ type: 'auth/setUser', user });
      setTimezoneStatus('Часовой пояс сохранён.', 'ok');
    } catch (error) {
      setTimezoneStatus(toUiError(error).message, 'error');
    }
  });

  return { show };
}
