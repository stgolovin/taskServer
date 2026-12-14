const LABELS = {
  pull: 'Потяните для обновления',
  ready: 'Отпустите для обновления',
  refresh: 'Обновление…',
};

const INTERACTIVE = 'input, textarea, select, button, a';

/**
 * Touch pull-to-refresh for the SPA. The callback re-renders the current route;
 * the native browser gesture is suppressed with `overscroll-behavior-y`.
 */
export function createPullToRefresh({ window, document, onRefresh, threshold = 64 } = {}) {
  if (!window || !document || typeof onRefresh !== 'function') return { destroy() {} };

  const doc = document;
  const navigator = window.navigator ?? {};
  const hasTouch = 'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0;
  if (!hasTouch) return { destroy() {} };

  const indicator = doc.createElement('div');
  indicator.className = 'pull-refresh';
  indicator.dataset.state = 'idle';
  indicator.setAttribute('role', 'status');
  indicator.setAttribute('aria-live', 'polite');
  const spinner = doc.createElement('span');
  spinner.className = 'pull-refresh-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  const label = doc.createElement('span');
  label.className = 'pull-refresh-label';
  indicator.append(spinner, label);
  doc.body.append(indicator);

  let startY = null;
  let distance = 0;
  let refreshing = false;

  function setProgress(progress, text) {
    indicator.style.setProperty('--pull-shift', `${Math.round(progress * 100)}%`);
    indicator.style.setProperty('--pull-opacity', String(progress));
    indicator.style.setProperty('--pull-turn', `${Math.round(progress * 270)}deg`);
    label.textContent = text;
  }

  function reset() {
    startY = null;
    distance = 0;
    indicator.dataset.state = 'idle';
    indicator.style.transition = '';
    setProgress(0, '');
  }

  function start(event) {
    if (refreshing || window.scrollY > 0) return;
    if (event.target?.closest?.(INTERACTIVE)) return;
    startY = event.touches?.[0]?.clientY ?? null;
    distance = 0;
    if (startY !== null) indicator.style.transition = 'none';
  }

  function move(event) {
    if (startY === null) return;
    const y = event.touches?.[0]?.clientY;
    if (typeof y !== 'number') return;

    const delta = y - startY;
    if (delta <= 0) {
      distance = 0;
      indicator.dataset.state = 'idle';
      setProgress(0, '');
      return;
    }

    event.preventDefault();
    distance = delta;
    const ready = distance >= threshold;
    indicator.dataset.state = ready ? 'ready' : 'pull';
    setProgress(Math.min(1, distance / threshold), ready ? LABELS.ready : LABELS.pull);
  }

  async function end() {
    if (startY === null) return;

    if (distance < threshold) {
      reset();
      return;
    }

    startY = null;
    refreshing = true;
    indicator.dataset.state = 'refresh';
    indicator.style.transition = '';
    setProgress(1, LABELS.refresh);

    try {
      await onRefresh();
    } finally {
      refreshing = false;
      reset();
    }
  }

  doc.addEventListener('touchstart', start, { passive: true });
  doc.addEventListener('touchmove', move, { passive: false });
  doc.addEventListener('touchend', end);
  doc.addEventListener('touchcancel', end);

  return {
    destroy() {
      doc.removeEventListener('touchstart', start);
      doc.removeEventListener('touchmove', move);
      doc.removeEventListener('touchend', end);
      doc.removeEventListener('touchcancel', end);
      indicator.remove();
    },
  };
}
