import { createApi } from './lib/api.js';
import { isValidDate, todayIn } from './lib/dates.js';
import { createNav } from './lib/nav.js';
import { createPullToRefresh } from './lib/pull-to-refresh.js';
import { createRouter, matchRoute } from './lib/router.js';
import { clearUser, readUser, writeUser } from './lib/session-cache.js';
import { createStore, initialState, rootReducer } from './lib/state.js';
import { isUnauthorized } from './lib/ui-error.js';
import { createAdminScreen } from './screens/admin.js';
import { createAuthScreen } from './screens/auth.js';
import { createDayScreen } from './screens/day.js';
import { createProfileScreen } from './screens/profile.js';
import { createSelfScreen } from './screens/self.js';

export function mountApp({
  document: doc = globalThis.document,
  window: win = globalThis.window,
  api = null,
  now = () => new Date(),
} = {}) {
  const client = api ?? createApi();
  const store = createStore(rootReducer, initialState);
  const dispatch = (action) => store.dispatch(action);

  const sections = {
    auth: doc.getElementById('auth-view'),
    day: doc.getElementById('day-view'),
    profile: doc.getElementById('profile-view'),
    self: doc.getElementById('self-view'),
    admin: doc.getElementById('admin-view'),
  };

  let currentRoute = matchRoute(win.location.pathname);
  let bootPromise = null;

  const router = createRouter({
    window: win,
    onChange: (route) => {
      currentRoute = route;
      void renderRoute(route);
    },
  });

  async function handleUnauthorized() {
    dispatch({ type: 'auth/clear' });
    dispatch({ type: 'admin/clear' });
    await router.navigate('/login', { replace: true });
  }

  function hideAllSections() {
    for (const section of Object.values(sections)) section.hidden = true;
  }

  const nav = createNav({ doc, client, dispatch, router });
  const authScreen = createAuthScreen({ doc, client, dispatch, router, section: sections.auth });
  const dayScreen = createDayScreen({ doc, client, store, dispatch, handleUnauthorized });
  const profileScreen = createProfileScreen({
    doc,
    client,
    dispatch,
    store,
    handleUnauthorized,
    section: sections.profile,
    win,
  });
  const selfScreen = createSelfScreen({
    doc,
    client,
    dispatch,
    store,
    handleUnauthorized,
    section: sections.self,
  });
  const adminScreen = createAdminScreen({
    doc,
    client,
    dispatch,
    store,
    handleUnauthorized,
    section: sections.admin,
    getRoute: () => currentRoute,
    now,
    win,
  });

  async function revalidate(cachedUser) {
    try {
      const user = await client.auth.me();
      dispatch({ type: 'auth/setUser', user });
    } catch (error) {
      if (isUnauthorized(error)) {
        clearUser(win);
        dispatch({ type: 'auth/clear' });
        if (currentRoute.name !== 'login' && currentRoute.name !== 'register') {
          await router.navigate('/login', { replace: true });
        }
        return;
      }
      // With a cached user a network hiccup keeps the session usable offline;
      // without one behave as before and show the login screen.
      if (!cachedUser) dispatch({ type: 'auth/clear' });
    }
  }

  function bootstrap() {
    dispatch({ type: 'auth/pending' });
    const cachedUser = readUser(win);
    if (cachedUser) dispatch({ type: 'auth/setUser', user: cachedUser });

    const revalidation = revalidate(cachedUser);
    return cachedUser ? Promise.resolve() : revalidation;
  }

  function ensureBooted() {
    bootPromise ??= bootstrap();
    return bootPromise;
  }

  async function renderRoute(route = currentRoute) {
    await ensureBooted();
    const { auth } = store.getState();

    if (auth.status !== 'authenticated') {
      if (route.name !== 'login' && route.name !== 'register') {
        await router.navigate('/login', { replace: true });
        return;
      }
    } else {
      if (route.name === 'login' || route.name === 'register') {
        await router.navigate('/', { replace: true });
        return;
      }
      if ((route.name === 'admin' || route.name === 'adminUser') && auth.user.role !== 'admin') {
        await router.navigate('/', { replace: true });
        return;
      }
      if (route.name === 'selfProfile' && String(route.params.id) !== String(auth.user.id)) {
        await router.navigate(`/users/${auth.user.id}`, { replace: true });
        return;
      }
    }

    hideAllSections();
    nav.update(store.getState().auth);

    switch (route.name) {
      case 'login':
        authScreen.show('login');
        break;
      case 'register':
        authScreen.show('register');
        break;
      case 'day': {
        const date = route.params.date ?? todayIn(auth.user.timezone ?? 'UTC', now());
        if (!isValidDate(date)) {
          await router.navigate('/', { replace: true });
          return;
        }
        sections.day.hidden = false;
        void dayScreen.load(date);
        break;
      }
      case 'profile':
        profileScreen.show();
        break;
      case 'selfProfile':
        selfScreen.show();
        break;
      case 'admin':
        adminScreen.showList();
        break;
      case 'adminUser':
        adminScreen.showUser(route.params.id);
        break;
      default:
        await router.navigate('/', { replace: true });
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in win.navigator)) return;
    win.navigator.serviceWorker.register('/sw.js').catch(() => {
      // PWA is an enhancement: a failed registration must not break the app.
    });
  }

  store.subscribe((state) => {
    nav.update(state.auth);
    dayScreen.render(state.day);
    authScreen.renderState(state.auth, currentRoute.name);
    adminScreen.renderState(state.admin, currentRoute.name);

    if (state.auth.user) writeUser(win, state.auth.user);
    else if (state.auth.status === 'anonymous') clearUser(win);
  });

  createPullToRefresh({ window: win, document: doc, onRefresh: () => renderRoute(currentRoute) });
  void renderRoute(matchRoute(win.location.pathname));
  registerServiceWorker();

  return { store, router, navigate: (path, options) => router.navigate(path, options) };
}
