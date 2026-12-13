import { el } from '../lib/dom.js';
import { enhancePasswordFields } from '../lib/password-field.js';
import { currentSubscription, isIos, isStandalone, pushSupport, urlBase64ToUint8Array } from '../lib/push.js';
import { isUnauthorized, toUiError } from '../lib/ui-error.js';

const UNSUPPORTED_TEXT = 'Этот браузер не поддерживает push-уведомления.';
const IOS_HOME_HINT =
  'На iPhone уведомления работают только в приложении с экрана «Домой»: откройте сайт в Safari, нажмите «Поделиться» → «На экран „Домой“» и запустите приложение оттуда.';
const DENIED_HINT = 'Разрешение на уведомления отклонено. Включите его в настройках браузера для этого сайта.';

export function createProfileScreen({
  doc,
  client,
  dispatch,
  store,
  handleUnauthorized,
  section,
  win = globalThis.window,
}) {
  function setStatus(id, text, kind) {
    const status = doc.getElementById(id);
    status.textContent = text;
    if (kind) status.dataset.kind = kind;
    else delete status.dataset.kind;
  }

  const setProfileStatus = (text, kind) => setStatus('profile-status', text, kind);
  const setTimezoneStatus = (text, kind) => setStatus('timezone-status', text, kind);
  const setNotificationsStatus = (text, kind) => setStatus('notifications-status', text, kind);
  const setDeviceStatus = (text, kind) => setStatus('notifications-device-status', text, kind);

  const notifications = {
    form: doc.getElementById('notifications-form'),
    time: doc.getElementById('notifications-time'),
    enabled: doc.getElementById('notifications-enabled'),
    hint: doc.getElementById('notifications-hint'),
    device: doc.getElementById('notifications-device'),
    subscribe: doc.getElementById('notifications-subscribe'),
    unsubscribe: doc.getElementById('notifications-unsubscribe'),
  };

  const pushState = {
    config: { enabled: false, publicKey: null },
    devices: [],
    subscription: null,
    permission: 'default',
    iosSafari: false,
  };

  enhancePasswordFields(doc.getElementById('password-form'));

  function populateTimezones(selected) {
    const zones =
      typeof Intl.supportedValuesOf === 'function'
        ? Intl.supportedValuesOf('timeZone')
        : ['UTC', 'Asia/Saigon', 'Europe/Berlin'];
    const select = doc.getElementById('timezone');
    select.replaceChildren(...zones.map((zone) => el(doc, 'option', { value: zone, text: zone })));
    select.value = zones.includes(selected) ? selected : 'UTC';
  }

  function hideNotifications() {
    notifications.form.hidden = true;
    notifications.device.hidden = true;
    notifications.hint.hidden = true;
  }

  function renderNotifications() {
    const settings = store.getState().auth.user?.notifications ?? { enabled: false, summaryTime: '09:00' };
    notifications.enabled.checked = settings.enabled;
    notifications.time.value = settings.summaryTime;

    const parts = [`Сводка ${settings.enabled ? 'включена' : 'выключена'}.`];
    parts.push(pushState.subscription ? 'Это устройство подключено.' : 'Это устройство не подключено.');
    if (pushState.devices.length > 0) parts.push(`Устройств: ${pushState.devices.length}.`);
    setNotificationsStatus(parts.join(' '), 'muted');

    const hint = pushState.iosSafari ? IOS_HOME_HINT : pushState.permission === 'denied' ? DENIED_HINT : '';
    notifications.hint.hidden = !hint;
    notifications.hint.textContent = hint;

    const canSubscribe = !pushState.iosSafari && pushState.permission !== 'denied';
    notifications.subscribe.hidden = Boolean(pushState.subscription);
    notifications.subscribe.disabled = !canSubscribe;
    notifications.unsubscribe.hidden = !pushState.subscription;
  }

  async function loadNotifications() {
    if (!pushSupport(win).supported) {
      setNotificationsStatus(UNSUPPORTED_TEXT, 'muted');
      hideNotifications();
      return;
    }

    try {
      pushState.config = (await client.push.config()) ?? { enabled: false, publicKey: null };
      if (!pushState.config.enabled) {
        setNotificationsStatus('Уведомления пока не настроены на сервере.', 'muted');
        hideNotifications();
        return;
      }

      pushState.iosSafari = isIos(win) && !isStandalone(win);
      pushState.permission = win.Notification?.permission ?? 'default';
      pushState.subscription = await currentSubscription(win);
      pushState.devices = (await client.push.subscriptions()) ?? [];

      notifications.form.hidden = false;
      notifications.device.hidden = false;
      renderNotifications();
    } catch (error) {
      setNotificationsStatus(toUiError(error).message, 'error');
      hideNotifications();
    }
  }

  async function subscribeDevice() {
    if (!pushState.config.enabled || !pushState.config.publicKey) return;

    setDeviceStatus('Подключаем…', 'muted');
    try {
      pushState.permission = await win.Notification.requestPermission();
      if (pushState.permission !== 'granted') {
        renderNotifications();
        return;
      }

      const registration = await win.navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(win, pushState.config.publicKey),
      });
      const payload = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
      await client.push.subscribe({
        endpoint: payload.endpoint,
        keys: { p256dh: payload.keys?.p256dh, auth: payload.keys?.auth },
      });

      if (!store.getState().auth.user?.notifications?.enabled) {
        const user = await client.auth.updateNotifications({
          enabled: true,
          summaryTime: notifications.time.value || '09:00',
        });
        dispatch({ type: 'auth/setUser', user });
      }

      await loadNotifications();
      setDeviceStatus('Устройство подключено.', 'ok');
    } catch (error) {
      setDeviceStatus(toUiError(error).message, 'error');
    }
  }

  async function unsubscribeDevice() {
    setDeviceStatus('Отключаем…', 'muted');
    try {
      const subscription = pushState.subscription ?? (await currentSubscription(win));
      const device = pushState.devices.find(
        (entry) => subscription?.endpoint && entry.endpoint === subscription.endpoint,
      );
      if (device) await client.push.unsubscribe(device.id);
      if (subscription && typeof subscription.unsubscribe === 'function') await subscription.unsubscribe();

      await loadNotifications();
      setDeviceStatus('Устройство отключено.', 'ok');
    } catch (error) {
      setDeviceStatus(toUiError(error).message, 'error');
    }
  }

  function show() {
    section.hidden = false;
    const { user } = store.getState().auth;
    doc.getElementById('profile-username').textContent = user?.username ?? '';
    doc.getElementById('password-form').reset();
    populateTimezones(user?.timezone ?? 'UTC');
    setProfileStatus('');
    setTimezoneStatus('');
    setNotificationsStatus('Проверяем доступность…', 'muted');
    setDeviceStatus('');
    hideNotifications();
    void loadNotifications();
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

  notifications.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const summaryTime = notifications.time.value;
    if (!summaryTime) {
      setNotificationsStatus('Укажите время сводки.', 'error');
      return;
    }

    setNotificationsStatus('Сохраняем…', 'muted');
    try {
      const user = await client.auth.updateNotifications({
        enabled: notifications.enabled.checked,
        summaryTime,
      });
      dispatch({ type: 'auth/setUser', user });
      renderNotifications();
      setNotificationsStatus('Настройки уведомлений сохранены.', 'ok');
    } catch (error) {
      setNotificationsStatus(toUiError(error).message, 'error');
    }
  });

  notifications.subscribe.addEventListener('click', () => void subscribeDevice());
  notifications.unsubscribe.addEventListener('click', () => void unsubscribeDevice());

  return { show };
}
