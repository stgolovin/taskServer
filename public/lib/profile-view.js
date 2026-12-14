import { renderDashboard } from './dashboard-view.js';
import { el } from './dom.js';
import { formatDate, renderStatsGrid, roleLabel, statusLabel } from './stats-view.js';

/** Personal page: own profile, statistics and history, deliberately without a calendar. */
export function renderSelfProfile(doc, { user, stats, activity = null, series = null }) {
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
    el(doc, 'h4', { class: 'dashboard-title', text: 'Обзор' }),
    renderStatsGrid(doc, stats, { lastLoginAt: user.lastLoginAt }),
    renderDashboard(doc, activity, series, stats),
  );
}
