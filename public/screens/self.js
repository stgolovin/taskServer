import { ApiError } from '../lib/api.js';
import { el } from '../lib/dom.js';
import { renderSelfProfile } from '../lib/profile-view.js';
import { isUnauthorized, toUiError, UNKNOWN_MESSAGE } from '../lib/ui-error.js';

export function createSelfScreen({ doc, client, dispatch, store, handleUnauthorized, section }) {
  function setStatus(text, kind) {
    const status = doc.getElementById('self-status');
    status.textContent = text;
    if (kind) status.dataset.kind = kind;
    else delete status.dataset.kind;
  }

  function renderContent() {
    const content = doc.getElementById('self-content');
    const profile = store.getState().profile;

    if (profile.user && profile.stats) {
      content.replaceChildren(
        renderSelfProfile(doc, {
          user: profile.user,
          stats: profile.stats,
          activity: profile.activity,
          series: profile.series,
        }),
      );
      return;
    }

    content.replaceChildren(
      el(doc, 'p', { class: 'empty', text: profile.loading ? 'Загрузка…' : 'Профиль недоступен.' }),
    );
  }

  async function load() {
    dispatch({ type: 'profile/loadStarted' });
    renderContent();

    try {
      const data = await client.me.dashboard();
      if (!data) throw new ApiError('internal_error', UNKNOWN_MESSAGE, { status: 0 });
      dispatch({
        type: 'profile/loaded',
        user: data.user,
        stats: data.stats,
        activity: data.activity,
        series: data.series,
      });
      renderContent();
      setStatus('');
    } catch (error) {
      if (isUnauthorized(error)) return handleUnauthorized();
      const uiError = toUiError(error);
      dispatch({ type: 'profile/loadFailed', error: uiError });
      renderContent();
      setStatus(uiError.message, 'error');
    }
  }

  function show() {
    section.hidden = false;
    setStatus('');
    void load();
  }

  return { show };
}
