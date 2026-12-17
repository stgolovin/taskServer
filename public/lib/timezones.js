/**
 * Options for the time-zone <select>. `Intl.supportedValuesOf('timeZone')`
 * differs between browsers and the server (e.g. Safari lists Asia/Ho_Chi_Minh
 * while Node lists Asia/Saigon) and omits UTC, so the stored value and UTC are
 * always present instead of silently falling back to the first option.
 */
const FALLBACK_ZONES = ['UTC', 'Asia/Saigon', 'Europe/Berlin'];

export function timezoneChoices(selected) {
  const base = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [...FALLBACK_ZONES];
  const zones = [...base];
  if (!zones.includes('UTC')) zones.unshift('UTC');

  const value = typeof selected === 'string' && selected ? selected : 'UTC';
  if (!zones.includes(value)) zones.unshift(value);
  return { zones, selected: value };
}
