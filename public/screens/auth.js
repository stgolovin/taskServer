import { renderAuth } from '../lib/auth-view.js';
import { enhancePasswordFields } from '../lib/password-field.js';
import { toUiError } from '../lib/ui-error.js';

export function createAuthScreen({ doc, client, dispatch, router, section }) {
  function show(mode) {
    section.hidden = false;
    section.replaceChildren(renderAuth(doc, mode));
    enhancePasswordFields(section);
    doc.getElementById('auth-username')?.focus();
  }

  section.addEventListener('submit', async (event) => {
    const form = event.target.closest?.('form#auth-form');
    if (!form) return;
    event.preventDefault();

    const mode = form.dataset.mode;
    const username = doc.getElementById('auth-username').value.trim();
    const password = doc.getElementById('auth-password').value;
    const timezone = doc.getElementById('auth-timezone')?.value;

    if (mode === 'register') {
      const confirmation = doc.getElementById('auth-password-confirm')?.value ?? '';
      if (password !== confirmation) {
        dispatch({ type: 'auth/setError', error: { message: 'Пароли не совпадают' } });
        doc.getElementById('auth-password-confirm')?.focus();
        return;
      }
    }

    dispatch({ type: 'auth/clearError' });
    dispatch({ type: 'auth/pending' });

    try {
      const user =
        mode === 'register'
          ? await client.auth.register(username, password, timezone)
          : await client.auth.login(username, password);

      dispatch({ type: 'auth/setUser', user });
      await router.navigate('/');
    } catch (error) {
      dispatch({ type: 'auth/setError', error: toUiError(error) });
    }
  });

  function renderState(auth, routeName) {
    if (routeName !== 'login' && routeName !== 'register') return;
    const error = doc.getElementById('auth-error');
    if (error) error.textContent = auth.error?.message ?? '';
    const submit = doc.querySelector('#auth-form button[type=submit]');
    if (submit) submit.disabled = auth.pending;
  }

  return { show, renderState };
}
