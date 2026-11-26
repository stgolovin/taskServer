/** Tiny history-API router: pure matching + link interception. */

export function matchRoute(path) {
  const clean = path.split('?')[0].replace(/\/+$/, '') || '/';

  if (clean === '/') return { name: 'day', params: { date: null } };
  if (clean === '/login') return { name: 'login', params: {} };
  if (clean === '/register') return { name: 'register', params: {} };
  if (clean === '/profile') return { name: 'profile', params: {} };
  if (clean === '/admin') return { name: 'admin', params: {} };

  const day = /^\/day\/(\d{4}-\d{2}-\d{2})$/.exec(clean);
  if (day) return { name: 'day', params: { date: day[1] } };

  const adminUser = /^\/admin\/users\/([0-9a-f]{24})$/.exec(clean);
  if (adminUser) return { name: 'adminUser', params: { id: adminUser[1] } };

  const selfUser = /^\/users\/([0-9a-f]{24})$/.exec(clean);
  if (selfUser) return { name: 'selfProfile', params: { id: selfUser[1] } };

  return { name: 'notFound', params: {} };
}

export function createRouter({ window, onChange }) {
  const doc = window.document;

  function navigate(path, { replace = false } = {}) {
    if (replace) window.history.replaceState({}, '', path);
    else window.history.pushState({}, '', path);
    onChange(matchRoute(path));
  }

  function onPopState() {
    onChange(matchRoute(window.location.pathname));
  }

  function onClick(event) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const link = event.target.closest?.('a[data-nav]');
    if (!link || link.target) return;

    const href = link.getAttribute('href');
    if (!href || !href.startsWith('/')) return;

    event.preventDefault();
    navigate(href);
  }

  window.addEventListener('popstate', onPopState);
  doc.addEventListener('click', onClick);

  return {
    navigate,
    current: () => matchRoute(window.location.pathname),
    destroy() {
      window.removeEventListener('popstate', onPopState);
      doc.removeEventListener('click', onClick);
    },
  };
}
