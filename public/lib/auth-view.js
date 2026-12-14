import { el } from './dom.js';

/** Login / registration form. Static markup only — no user data is injected. */
export function renderAuth(doc, mode) {
  const isRegister = mode === 'register';

  return el(
    doc,
    'div',
    { class: 'auth-inner' },
    el(doc, 'h2', { class: 'section-title', id: 'auth-heading', text: isRegister ? 'Регистрация' : 'Вход' }),
    isRegister ? null : el(doc, 'p', { class: 'hint', text: 'Войдите, чтобы увидеть свои задачи.' }),
    el(
      doc,
      'form',
      { id: 'auth-form', dataset: { mode }, autocomplete: 'off', class: 'stack' },
      el(doc, 'label', { for: 'auth-username', class: 'field-label', text: 'Имя пользователя' }),
      el(doc, 'input', {
        id: 'auth-username',
        name: 'username',
        type: 'text',
        autocomplete: 'username',
        autocapitalize: 'none',
        spellcheck: 'false',
        maxlength: '32',
        required: true,
      }),
      el(doc, 'label', { for: 'auth-password', class: 'field-label', text: 'Пароль' }),
      el(doc, 'input', {
        id: 'auth-password',
        name: 'password',
        type: 'password',
        autocomplete: isRegister ? 'new-password' : 'current-password',
        minlength: isRegister ? '10' : null,
        required: true,
      }),
      isRegister
        ? [
            el(doc, 'label', { for: 'auth-password-confirm', class: 'field-label', text: 'Повторите пароль' }),
            el(doc, 'input', {
              id: 'auth-password-confirm',
              name: 'passwordConfirm',
              type: 'password',
              autocomplete: 'new-password',
              minlength: '10',
              required: true,
            }),
          ]
        : null,
      isRegister ? timezoneField(doc) : null,
      el(doc, 'button', {
        type: 'submit',
        class: 'btn btn-ink',
        text: isRegister ? 'Зарегистрироваться' : 'Войти',
      }),
    ),
    el(doc, 'p', { id: 'auth-error', class: 'status', role: 'alert' }),
    el(
      doc,
      'p',
      { class: 'switch' },
      isRegister ? 'Уже есть аккаунт? ' : 'Нет аккаунта? ',
      el(doc, 'a', {
        href: isRegister ? '/login' : '/register',
        'data-nav': true,
        text: isRegister ? 'Войти' : 'Зарегистрироваться',
      }),
    ),
  );
}

function timezoneField(doc) {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC'];
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const selectedZone = zones.includes(browserZone) ? browserZone : 'UTC';

  return el(
    doc,
    'label',
    { class: 'field-label', for: 'auth-timezone' },
    'Часовой пояс',
    el(
      doc,
      'select',
      { id: 'auth-timezone', name: 'timezone', 'aria-label': 'Часовой пояс' },
      ...zones.map((zone) => el(doc, 'option', { value: zone, text: zone, selected: zone === selectedZone })),
    ),
  );
}
