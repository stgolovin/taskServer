import { formatDay } from './dates.js';
import { el } from './dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const shortMonth = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', month: 'short' });

function svgEl(doc, tag, attrs = {}, ...children) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') {
      node.textContent = String(value);
      continue;
    }
    node.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child);
  }
  return node;
}

function section(doc, title, ...children) {
  return el(
    doc,
    'section',
    { class: 'dashboard-section' },
    el(doc, 'h4', { class: 'dashboard-title', text: title }),
    ...children,
  );
}

function chunks(days, size) {
  const result = [];
  for (let index = 0; index < days.length; index += size) result.push(days.slice(index, index + size));
  return result;
}

function monthLabel(date) {
  return shortMonth.format(new Date(`${date.slice(0, 7)}-01T12:00:00.000Z`));
}

function heatmap(doc, activity) {
  const weeks = chunks(activity.days, 7);
  const months = [];
  for (const week of weeks) {
    const month = week[0]?.date.slice(0, 7) ?? '';
    const previous = months.at(-1);
    months.push(previous?.key === month ? null : { key: month, label: monthLabel(week[0].date) });
  }

  const closedDays = activity.days.filter((day) => day.status === 'closed').length;
  const grid = el(
    doc,
    'div',
    { class: 'heatmap-grid', 'aria-hidden': 'true' },
    ...weeks.map((week) =>
      el(
        doc,
        'div',
        { class: 'heatmap-week' },
        ...week.map((day) => {
          const classes = ['heatmap-cell'];
          if (day.date > activity.today) classes.push('is-future');
          else if (day.status === 'closed') classes.push('is-closed');
          else if (day.status === 'open') classes.push('is-open');
          else classes.push('is-empty');
          return el(doc, 'span', {
            class: classes.join(' '),
            title: `${formatDay(day.date)}: ${day.closed}/${day.total}`,
          });
        }),
      ),
    ),
  );

  return section(
    doc,
    'Активность',
    el(doc, 'p', { class: 'dashboard-hint', text: `12 недель · закрыто дней: ${closedDays}` }),
    el(
      doc,
      'div',
      { class: 'heatmap', role: 'img', 'aria-label': `Активность за 12 недель: закрыто дней ${closedDays}` },
      el(
        doc,
        'div',
        { class: 'heatmap-months', 'aria-hidden': 'true' },
        ...months.map((month) => el(doc, 'span', { text: month?.label ?? '' })),
      ),
      el(
        doc,
        'div',
        { class: 'heatmap-body' },
        el(
          doc,
          'div',
          { class: 'heatmap-weekdays', 'aria-hidden': 'true' },
          ...WEEKDAYS.map((label) => el(doc, 'span', { text: label })),
        ),
        grid,
      ),
    ),
  );
}

function dailyChart(doc, activity) {
  const past = activity.days.filter((day) => day.date <= activity.today).slice(-30);
  if (past.length === 0)
    return section(doc, 'Закрытые задачи', el(doc, 'p', { class: 'dashboard-empty', text: 'Пока нет данных.' }));

  const width = 320;
  const height = 120;
  const left = 22;
  const right = 6;
  const top = 10;
  const bottom = 24;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const max = Math.max(1, ...past.map((day) => day.closed));
  const barWidth = Math.max(2, plotWidth / past.length - 2);
  const step = plotWidth / past.length;
  const totalClosed = past.reduce((sum, day) => sum + day.closed, 0);

  const bars = past.map((day, index) => {
    const x = left + index * step + (step - barWidth) / 2;
    const barHeight = (day.closed / max) * plotHeight;
    const y = top + plotHeight - barHeight;
    return svgEl(doc, 'rect', {
      class: 'daily-bar',
      x: x.toFixed(2),
      y: y.toFixed(2),
      width: barWidth.toFixed(2),
      height: Math.max(0, barHeight).toFixed(2),
      rx: 1,
    });
  });

  const chart = svgEl(
    doc,
    'svg',
    {
      class: 'daily-chart',
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-label': `Закрытые задачи за 30 дней: всего ${totalClosed}`,
    },
    svgEl(doc, 'line', {
      class: 'chart-axis',
      x1: left,
      y1: top + plotHeight,
      x2: width - right,
      y2: top + plotHeight,
    }),
    svgEl(doc, 'line', { class: 'chart-axis', x1: left, y1: top, x2: left, y2: top + plotHeight }),
    svgEl(doc, 'text', { class: 'chart-label', x: 4, y: top + 4, text: String(max) }),
    svgEl(doc, 'text', { class: 'chart-label', x: 4, y: top + plotHeight + 4, text: '0' }),
    ...bars,
    svgEl(doc, 'text', {
      class: 'chart-label',
      x: left,
      y: height - 4,
      text: formatDay(past[0].date).replace(/^.*, /, ''),
    }),
    svgEl(doc, 'text', {
      class: 'chart-label',
      x: width - right,
      y: height - 4,
      'text-anchor': 'end',
      text: formatDay(past.at(-1).date).replace(/^.*, /, ''),
    }),
  );

  return section(
    doc,
    'Закрытые задачи',
    el(doc, 'p', { class: 'dashboard-hint', text: 'за последние 30 дней' }),
    chart,
  );
}

function weeklyGoals(doc, activity) {
  const hasGoals = activity.weeks.some((week) => week.total > 0);
  if (!hasGoals) {
    return section(doc, 'Недельные цели', el(doc, 'p', { class: 'dashboard-empty', text: 'Пока нет данных.' }));
  }

  return section(
    doc,
    'Недельные цели',
    el(
      doc,
      'div',
      { class: 'week-bars' },
      ...activity.weeks.map((week) => {
        const pct = week.total === 0 ? 0 : Math.round((week.closed / week.total) * 100);
        const fill = el(doc, 'span', {
          class: 'week-bar-fill',
          'aria-hidden': 'true',
        });
        fill.style.width = `${pct}%`;
        return el(
          doc,
          'div',
          { class: 'week-bar-row' },
          el(doc, 'span', { class: 'week-bar-label', text: week.week.slice(5) }),
          el(doc, 'span', { class: 'week-bar-track' }, fill),
          el(doc, 'span', { class: 'week-bar-value', text: `${week.closed}/${week.total}` }),
        );
      }),
    ),
  );
}

function seriesBreakdown(doc, series) {
  if (!Array.isArray(series) || series.length === 0) return null;

  return section(
    doc,
    'По заданиям',
    el(doc, 'p', { class: 'dashboard-hint', text: 'за последние 30 дней' }),
    el(
      doc,
      'ul',
      { class: 'series-list' },
      ...series.map((item) => {
        const fill = el(doc, 'span', { class: 'series-bar-fill', 'aria-hidden': 'true' });
        fill.style.width = `${item.completionPct}%`;
        return el(
          doc,
          'li',
          { class: 'series-row' },
          el(
            doc,
            'div',
            { class: 'series-head' },
            el(doc, 'span', { class: 'series-name', text: item.title }),
            el(doc, 'span', { class: 'series-pct', text: `${item.completionPct}%` }),
          ),
          el(
            doc,
            'span',
            {
              class: 'series-track',
              role: 'img',
              'aria-label': `${item.title}: выполнено ${item.completionPct}%`,
            },
            fill,
          ),
          el(doc, 'p', {
            class: 'series-meta',
            text: `${item.closed}/${item.planned} · серия ${item.currentStreak} · лучшая ${item.bestStreak}`,
          }),
        );
      }),
    ),
  );
}

const MILESTONES = [
  { id: 'streak-3', label: '3 дня подряд', kind: 'dayStreak', target: 3 },
  { id: 'streak-7', label: '7 дней подряд', kind: 'dayStreak', target: 7 },
  { id: 'streak-14', label: '14 дней подряд', kind: 'dayStreak', target: 14 },
  { id: 'streak-30', label: '30 дней подряд', kind: 'dayStreak', target: 30 },
  { id: 'streak-60', label: '60 дней подряд', kind: 'dayStreak', target: 60 },
  { id: 'closed-10', label: 'Закрыто 10 дней', kind: 'closedDays', target: 10 },
  { id: 'closed-30', label: 'Закрыто 30 дней', kind: 'closedDays', target: 30 },
  { id: 'closed-60', label: 'Закрыто 60 дней', kind: 'closedDays', target: 60 },
  { id: 'weekly-2', label: '2 недели подряд', kind: 'weeklyStreak', target: 2 },
  { id: 'weekly-4', label: '4 недели подряд', kind: 'weeklyStreak', target: 4 },
  { id: 'weekly-8', label: '8 недель подряд', kind: 'weeklyStreak', target: 8 },
];

/** Read-only milestones derived from existing statistics and activity. */
export function buildMilestones(stats, activity) {
  const closedDays = (activity?.days ?? []).filter((day) => day.status === 'closed').length;
  const values = {
    dayStreak: stats?.streakDays ?? 0,
    closedDays,
    weeklyStreak: stats?.weeklyStreak ?? 0,
  };

  return MILESTONES.map((milestone) => {
    const value = values[milestone.kind] ?? 0;
    return { ...milestone, value, achieved: value >= milestone.target };
  });
}

function milestones(doc, stats, activity) {
  if (!stats) return null;

  const all = buildMilestones(stats, activity);
  const earned = all.filter((milestone) => milestone.achieved);
  const next = all.find((milestone) => !milestone.achieved);

  return section(
    doc,
    'Вехи',
    earned.length > 0
      ? el(
          doc,
          'ul',
          { class: 'milestones' },
          ...earned.map((milestone) => el(doc, 'li', { class: 'milestone is-earned', text: milestone.label })),
        )
      : el(doc, 'p', { class: 'dashboard-empty', text: 'Пока нет вех — продолжайте отмечать задания.' }),
    next
      ? el(doc, 'p', {
          class: 'dashboard-hint milestone-next',
          text: `Следующая цель: ${next.label} (${next.value}/${next.target})`,
        })
      : null,
  );
}

/** Dashboard sections for the personal profile. Read-only and dependency-free. */
export function renderDashboard(doc, activity, series = [], stats = null) {
  if (!activity || !Array.isArray(activity.days)) {
    return el(doc, 'p', { class: 'dashboard-empty', text: 'Пока нет данных.' });
  }

  return el(
    doc,
    'div',
    { class: 'dashboard' },
    milestones(doc, stats, activity),
    heatmap(doc, activity),
    dailyChart(doc, activity),
    weeklyGoals(doc, activity),
    seriesBreakdown(doc, series),
  );
}
