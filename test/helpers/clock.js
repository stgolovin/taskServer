/** Controllable clock: tests never depend on wall time. */
export function createClock(start = '2026-11-22T12:00:00.000Z') {
  let current = new Date(start);
  const initial = start;

  return {
    now: () => new Date(current),
    set(value) {
      current = new Date(value);
    },
    reset(value = initial) {
      current = new Date(value);
    },
    advanceDays(days) {
      current = new Date(current.getTime() + days * 24 * 60 * 60 * 1000);
    },
  };
}
