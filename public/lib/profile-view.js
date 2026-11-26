import { el } from './dom.js';
import { formatDate, renderStatsGrid, roleLabel, statusLabel } from './stats-view.js';

/** Personal page: own profile and statistics, deliberately without a calendar. */
export function renderSelfProfile(doc, { user, stats }) {
  return el(
    doc,
    'div',
    { class: 'detail self-profile' },
    el(
      doc,
      'header',
      { class: 'detail-head' },
      el(doc, 'h3', { class: 'detail-title', text: user.username }),
      el(doc, 'p', {
        class: 'meta',
        text: `${roleLabel(user.role)} · ${statusLabel(user.status)} · ${user.timezone ?? 'UTC'} · с ${formatDate(user.createdAt)}`,
      }),
    ),
    renderStatsGrid(doc, stats, { lastLoginAt: user.lastLoginAt }),
  );
}
